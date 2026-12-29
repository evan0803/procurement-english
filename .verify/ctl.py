# 對照：同一台模擬器裡，普通按鈕／昨天版／新版，點擊有沒有成立、觸碰了多久
import subprocess,sys,time,json,os
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.actions.action_builder import ActionBuilder
from selenium.webdriver.common.actions.pointer_input import PointerInput
UD=sys.argv[1]; srv=subprocess.Popen([sys.executable,'.verify/server.py']); time.sleep(1); os.makedirs('out',exist_ok=True)
o=webdriver.SafariOptions(); o.set_capability('platformName','iOS'); o.set_capability('safari:useSimulator',True); o.set_capability('safari:deviceType','iPhone'); o.set_capability('safari:deviceUDID',UD)
subprocess.run(['xcrun','simctl','openurl',UD,'http://localhost:8123/app/plain.html']); time.sleep(60)
for k in range(5):
    try: d=webdriver.Safari(options=o); break
    except Exception as e: print('session 第',k+1,'次失敗',flush=True); time.sleep(15)
J=lambda s,*a:d.execute_script('return '+s,*a)
SPY="""window.__t=[];for(const k of['touchstart','touchend','touchcancel','pointerup','click'])document.addEventListener(k,e=>__t.push([k,Math.round(performance.now())]),true);"""
def go(name,url,bid):
    d.get('http://localhost:8123/app/'+url); time.sleep(3); 
    for how in('click','actions'):
        res=[]
        for _ in range(8):
            d.execute_script(SPY.replace("window.__t=[];","window.__t=window.__t||[];window.__t.length=0;") if J('!window.__spy') else "window.__t.length=0"); d.execute_script('window.__spy=1')
            try:
                e=d.find_element(By.ID,bid)
                if not e.is_displayed(): res.append('隱藏'); break
                if how=='click': e.click()
                else:
                    r=J("(()=>{const r=document.getElementById(%s).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()"%json.dumps(bid)); a=ActionBuilder(d,mouse=PointerInput('touch','f'),duration=0); a.pointer_action.move_to_location(int(r[0]),int(r[1])); a.pointer_action.pointer_down(); a.pointer_action.pointer_up(); a.perform()
            except Exception as x: res.append(type(x).__name__); continue
            time.sleep(2.2); t=J('__t'); s=[x[1] for x in t if x[0]=='touchstart']; en=[x[1] for x in t if x[0]=='touchend']
            res.append(('點到' if any(x[0]=='click' for x in t) else '沒點到')+' %sms'%((en[0]-s[0]) if s and en else '?'))
            if any(x[0]=='click' for x in t) and name!='普通按鈕': d.get('http://localhost:8123/app/'+url); time.sleep(3)
        print(name,how,res,flush=True)
go('普通按鈕','plain.html','b'); go('昨天版','old.html','b-play'); go('新版','quick.html','b-start'); go('普通按鈕','plain.html','b')
print('負載',os.getloadavg()); d.quit(); srv.terminate()
