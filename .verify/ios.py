# 在 iPhone 模擬器的 Safari 實際操作一輪。每一段各自保護，一次跑完把能知道的都記下來
import subprocess,sys,time,json,os,traceback
from selenium import webdriver
from selenium.webdriver.common.by import By
UD=sys.argv[1]; srv=subprocess.Popen([sys.executable,'.verify/server.py']); time.sleep(1); os.makedirs('out',exist_ok=True)
o=webdriver.SafariOptions(); o.set_capability('platformName','iOS'); o.set_capability('safari:useSimulator',True); o.set_capability('safari:deviceType','iPhone'); o.set_capability('safari:deviceUDID',UD)
subprocess.run(['xcrun','simctl','openurl',UD,'http://localhost:8123/app/icons/quick-180.png']); time.sleep(25)   # 先把 Safari 暖開
for k in range(5):
    try: d=webdriver.Safari(options=o); break
    except Exception as e:
        print('session 第',k+1,'次失敗',str(e)[:120],flush=True); time.sleep(15)
else: subprocess.run(['xcrun','simctl','io',UD,'screenshot','--type=jpeg','out/no-session.jpg']); sys.exit('沒有 session')
d.set_script_timeout(20); print(d.capabilities.get('safari:platformVersion'),d.capabilities.get('safari:deviceName'),flush=True)
J=lambda s,*a:d.execute_script('return '+s,*a)
R=[]
def ok(c,m): R.append(bool(c)); print(('  ok  ' if c else ' FAIL ')+m,flush=True)
def until(s,t=15):
    e=time.time()+t
    while time.time()<e:
        if J(s): return True
        time.sleep(.1)
    return False
def phone(n): subprocess.run(['xcrun','simctl','io',UD,'screenshot','--type=jpeg',f'out/{n}.jpg'],capture_output=True)
SPY="""window.__t=[];window.__c=0;window.__ev=[];window.__no=0;
for(const k of['touchstart','touchend','click'])document.addEventListener(k,e=>{const p=(e.changedTouches&&e.changedTouches[0])||e;__t.push(k+':'+(e.target.id||e.target.parentNode&&e.target.parentNode.id||e.target.tagName)+'@'+Math.round(p.clientX)+','+Math.round(p.clientY));if(k==='click')__c++},true);
for(const k of['play','playing','pause','ended','error','stalled','waiting'])audio.addEventListener(k,()=>__ev.push(k+'@'+Math.round(performance.now())));
const P=HTMLMediaElement.prototype,F=P.play;P.play=function(){const r=F.call(this);r&&r.catch(e=>{__ev.push('reject:'+e.name);if(e.name==='NotAllowedError')__no++});return r}"""
def tap(i):
    for k in range(4):
        n=J('window.__c||0'); box=J("(()=>{const r=document.getElementById(arguments[0]).getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,h=document.elementFromPoint(x,y);return [Math.round(x),Math.round(y),h&&(h.id||h.parentNode.id)]})()".replace('arguments[0]',json.dumps(i)))
        try: d.find_element(By.ID,i).click()
        except Exception as e: print('   tap',i,type(e).__name__); return False
        e=time.time()+1.2
        while time.time()<e:
            if J('window.__c||0')>n:
                if k: print('   tap',i,'第',k+1,'次才點到',box)
                return True
            time.sleep(.05)
        print('   tap',i,'沒收到點擊',box,J('(window.__t||[]).slice(-3)'),'vv',J('[innerHeight,visualViewport.height,visualViewport.offsetTop,scrollY]'))
    return False
def part(f):
    try: f()
    except Exception as e: R.append(False); print(' FAIL',f.__name__,type(e).__name__,str(e)[:200]); traceback.print_exc(limit=2); phone('err-'+f.__name__)
U='http://localhost:8123/app/quick.html'
def boot():
    d.get(U); print(J('navigator.userAgent')); ok(until("view==='listen'&&media.get(cur.id)&&media.get(cur.id).peaks"),'開啟、抓到音檔、解出波形')
    print('  view',J('[innerWidth,innerHeight,document.documentElement.scrollWidth,document.documentElement.clientHeight]'),'字型',J("getComputedStyle(document.getElementById('t-en')).fontFamily").split(',')[0]); phone('1-start')
def first():
    d.execute_script(SPY); ok(tap('b-start'),'點得到開始鈕'); ok(until('audio.currentTime>0.2',8),'按開始後有聲音 '+str(J('[audio.currentTime,audio.playbackRate,audio.duration,__ev]'))); phone('2-listen'); ok(until('!playing',15),'播到人聲結束就停')
    tap('b-yes'); time.sleep(.6); phone('3-answer'); ok(J("view==='answer'"),'進入答案'); ok(until("view!=='answer'",9),'自動換下一句 → '+J('view'))
def rounds():
    miss=False
    for _ in range(16):
        v=J('view')
        if v=='done': break
        time.sleep(.45)
        if v=='listen': ok(until('audio.currentTime>0.1&&playing',6),'計時器換頁後自動播放，倍速 '+str(J('audio.playbackRate'))); tap('b-yes')
        elif v=='say' and not miss:
            miss=True; phone('4-say'); tap('b-hint'); time.sleep(.4); phone('5-hint'); tap('b-no'); time.sleep(.3); ok(until('audio.currentTime>0.1&&audio.playbackRate===.75',6),'答錯：慢速播放'); phone('6-miss'); ok(until('playing&&audio.playbackRate===1',25),'接著正常速度（程式觸發）'); time.sleep(.5); tap('b-next'); time.sleep(.3); continue
        elif v=='say': tap('b-yes'); ok(until('audio.currentTime>0.1&&playing',6),'說對：播標準唸法')
        else: tap('b-next')
        until("view!=='answer'",20)
    time.sleep(.6); phone('7-done'); ok(J("view==='done'"),'做完一輪'); ok(J('__no')==0,'沒有任何播放被擋；事件 '+str(J('__ev.filter(x=>/reject|error/.test(x))'))); ok(until("Object.keys(read(K.pending,{})).length===0",8),'進度都上傳了')
def cached():
    ok(until("!!navigator.serviceWorker.controller",10),'離線功能已啟用'); time.sleep(2); d.get(U); until("view==='listen'"); d.execute_script(SPY); time.sleep(1.5); tap('b-start'); ok(until('audio.currentTime>0.2',8),'第二次開啟，經由快取播放 '+str(J('[audio.duration,audio.error&&audio.error.code,__ev]')))
    print('  音檔快取',d.execute_async_script("const cb=arguments[arguments.length-1];caches.open('prcmt-audio-v1').then(c=>c.keys()).then(k=>cb(k.length))"))
def offline():
    srv.terminate(); srv.wait(); time.sleep(.5); d.get(U); ok(until("view==='listen'",15),'伺服器關掉（離線）仍可開啟'); d.execute_script(SPY); time.sleep(1); tap('b-start'); ok(until('audio.currentTime>0.2&&!audio.error',8),'離線仍可播放 '+str(J('[audio.src.slice(-44),audio.error&&audio.error.code,__ev]'))); phone('8-offline')
for f in(boot,first,rounds,cached,offline): part(f)
print('通過',sum(R),'/',len(R))
try: d.quit()
except Exception as e: print(e)
if srv.poll() is None: srv.terminate()
sys.exit(0 if all(R) else 1)
