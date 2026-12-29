# 驗證用：靜態檔＋假的 Supabase。詞彙用 repo 裡既有的 data/vocabulary.json 種子檔，寫入只留在記憶體
import http.server, json, os, re, sys, threading, urllib.parse
ROOT=os.getcwd(); r=json.load(open('data/vocabulary.json')); V=r.get('vocabulary',r)
for i,v in enumerate(V): v.setdefault('created_at','2026-06-24T00:00:00Z'); v['example']=v.get('example') or v['english']; v.setdefault('collocation',None); v.setdefault('phonetic',None); v.setdefault('example_zh',v.get('chinese'))
P={v['id']:dict(vocabulary_id=v['id'],ease_factor=2.5,interval_days=15,repetitions=3,next_review='2026-09-01',lapses=0,total_reviews=3) for v in V[20:60]}
DAYS={}; POSTS=[]
class H(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(self,*a): pass
    def out(self,code,body=b'',ct='application/json',extra=None):
        self.send_response(code); self.send_header('Content-Type',ct); self.send_header('Content-Length',str(len(body)))
        for k in('Origin','Headers','Methods'): self.send_header('Access-Control-Allow-'+k,'*' if k!='Headers' else 'apikey,authorization,content-type,prefer')
        for k,v in (extra or {}).items(): self.send_header(k,v)
        self.end_headers(); self.wfile.write(body)
    def do_OPTIONS(self): self.out(204)
    def do_GET(self):
        u=urllib.parse.urlparse(self.path); q=urllib.parse.parse_qs(u.query)
        if u.path.startswith('/rest/v1/'):
            t=u.path.split('/')[-1]; o=int(q.get('offset',['0'])[0]); rows=V if t=='vocabulary' else sorted(P.values(),key=lambda p:p['vocabulary_id']) if t=='study_progress' else list(DAYS.values())
            return self.out(200,json.dumps(rows[o:o+1000],ensure_ascii=False).encode())
        p=os.path.normpath(ROOT+urllib.parse.unquote(u.path))
        if os.path.isdir(p): p+='/index.html'
        if not os.path.isfile(p): return self.out(404)
        b=open(p,'rb').read()
        if p.endswith('.html'): b=b.replace(b'https://idomnpkciupehnpthmgx.supabase.co',b'http://localhost:8123')
        ct={'html':'text/html; charset=utf-8','js':'text/javascript','json':'application/json','mp3':'audio/mpeg','png':'image/png'}.get(p.rsplit('.',1)[-1],'application/octet-stream')
        m=re.match(r'bytes=(\d+)-(\d*)$',self.headers.get('Range') or '')
        if m:
            a=int(m[1]); e=min(int(m[2]) if m[2] else len(b)-1,len(b)-1); return self.out(206,b[a:e+1],ct,{'Content-Range':f'bytes {a}-{e}/{len(b)}','Accept-Ranges':'bytes'})
        self.out(200,b,ct,{'Accept-Ranges':'bytes'})
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0))); t=self.path.split('/')[-1]
        for r in (body if isinstance(body,list) else [body]):
            POSTS.append(t)
            if t=='study_progress': P[r['vocabulary_id']]={**P.get(r['vocabulary_id'],{}),**r}
            else: DAYS[r['stat_date']]=r
        self.out(201)
http.server.ThreadingHTTPServer(('127.0.0.1',8123),H).serve_forever()
