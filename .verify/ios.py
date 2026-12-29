# 在 iPhone 模擬器的 Safari 實際操作一輪
import subprocess,sys,time,json,os
from selenium import webdriver
from selenium.webdriver.common.by import By
srv=subprocess.Popen([sys.executable,'.verify/server.py']); time.sleep(1); os.makedirs('out',exist_ok=True)
o=webdriver.SafariOptions(); o.set_capability('platformName','iOS'); o.set_capability('safari:useSimulator',True); o.set_capability('safari:deviceType','iPhone')
if len(sys.argv)>1: o.set_capability('safari:deviceUDID',sys.argv[1])
t=time.time(); d=webdriver.Safari(options=o); print('session',round(time.time()-t),'s',d.capabilities.get('safari:platformVersion'),d.capabilities.get('safari:deviceName'),flush=True)
J=lambda s,*a:d.execute_script('return '+s,*a)
R=[]
def ok(c,m): R.append(bool(c)); print(('  ok  ' if c else ' FAIL ')+m,flush=True)
def until(s,t=15):
    e=time.time()+t
    while time.time()<e:
        if J(s): return True
        time.sleep(.1)
    return False
def tap(i): d.find_element(By.ID,i).click()
def shot(n): d.save_screenshot(f'out/{n}.png')
try:
    U='http://localhost:8123/app/quick.html'; d.get(U); print(J('navigator.userAgent')); ok(until("view==='listen'&&!!media.get(cur.id)&&!!media.get(cur.id).peaks"),'開啟、抓到音檔、解出波形'); shot('1-start'); print('  view',J('[innerWidth,innerHeight,document.documentElement.scrollWidth]'),'font',J("getComputedStyle(document.getElementById('t-en')).fontFamily").split(',')[0])
    d.execute_script("window.__ev=[];['play','playing','pause','ended','error','stalled'].forEach(k=>audio.addEventListener(k,()=>__ev.push(k+'@'+Math.round(performance.now()))));window.__no=0;const p=HTMLMediaElement.prototype,f=p.play;p.play=function(){const r=f.call(this);r&&r.catch(e=>{if(e.name==='NotAllowedError')window.__no++});return r}")
    tap('b-start'); ok(until('audio.currentTime>0.2',8),'按開始後有聲音 '+str(J('[audio.currentTime,audio.playbackRate,__no,__ev]'))); shot('2-listen'); ok(until('!playing',15),'播到人聲結束就停')
    tap('b-yes'); time.sleep(.5); shot('3-answer'); ok(J("view==='answer'"),'進入答案'); v0=J('cur.id'); ok(until("view!=='answer'",9),'自動換下一句')
    # 逐題做，特別看「不是手指直接觸發」的播放有沒有被 iOS 擋
    auto=0; miss=False
    for _ in range(14):
        v=J('view')
        if v=='done': break
        time.sleep(.45)
        if v=='listen':
            ok(until('audio.currentTime>0.1&&playing',6),'倒數換頁後自動播放 倍速 '+str(J('audio.playbackRate'))); auto+=1; tap('b-yes')
        elif v=='say':
            if not miss: shot('4-say'); tap('b-hint'); time.sleep(.4); shot('5-hint'); tap('b-no'); miss=True; time.sleep(.4); ok(until('audio.currentTime>0.1&&audio.playbackRate===.75',6),'答錯：慢速播放'); shot('6-miss'); ok(until('playing&&audio.playbackRate===1',20),'接著正常速度（程式觸發）'); time.sleep(.4); tap('b-next'); continue
            tap('b-yes'); ok(until('audio.currentTime>0.1&&playing',6),'說對：播標準唸法')
        until("view!=='answer'",20)
    time.sleep(.6); shot('7-done'); ok(J("view==='done'"),'做完一輪'); ok(J('__no')==0,'沒有任何播放被擋 '+str(J('__no'))); ok(until("Object.keys(read(K.pending,{})).length===0",8),'進度都上傳了')
    ok(until("!!navigator.serviceWorker.controller",10),'離線功能已啟用'); time.sleep(3)
    d.get(U); until("view==='listen'"); time.sleep(1.5); tap('b-start'); ok(until('audio.currentTime>0.2',8),'第二次開啟，經由快取播放 '+str(J('[audio.duration,audio.error&&audio.error.code]'))); print('  cache',d.execute_async_script("const cb=arguments[arguments.length-1];caches.open('prcmt-audio-v1').then(c=>c.keys()).then(k=>cb(k.length))"))
    q=J('round.queue[0]'); srv.terminate(); srv.wait(); time.sleep(.5)
    d.get(U); ok(until("view==='listen'",15),'伺服器關掉（離線）仍可開啟'); time.sleep(1); tap('b-start'); ok(until('audio.currentTime>0.2&&!audio.error',8),'離線仍可播放 '+str(J('[audio.src.slice(-40),audio.error&&audio.error.code]'))); shot('8-offline')
finally:
    print('通過',sum(R),'/',len(R)); 
    try: d.quit()
    except Exception as e: print(e)
    srv.poll() is None and srv.terminate()
