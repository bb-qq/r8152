'use strict';

const statsInterval=500;

async function adapterRequest(action,device,changes={},signal,history=false){
    try{
        const response=await fetch('api.cgi',{method:'POST',signal,headers:{'Content-Type':'application/json','X-USB-LAN':'1'},
            body:JSON.stringify({Action:action,Changes:changes,Port:device.Name,Index:device.Index,History:history})});
        if(response.ok===false)return {httpStatus:response.status};
        return {result:await response.json().catch(()=>null)};
    }catch{
        return {networkError:true};
    }
}

function pollStatistics(device,receive){
    const request=new AbortController();
    let timer, lastSuccess;
    async function refresh(){
        const next=performance.now()+statsInterval;
        const history=lastSuccess==null || performance.now()-lastSuccess>statsInterval*1.5;
        const response=await adapterRequest('stats',device,{},request.signal,history);
        if(request.signal.aborted)return;
        if(response.result?.State)lastSuccess=performance.now();
        timer=setTimeout(refresh,Math.max(0,next-performance.now()));
        receive({...response,receivedAt:performance.timeOrigin+performance.now()});
    }
    refresh();
    return ()=>{
        clearTimeout(timer);
        request.abort();
    };
}

if(typeof WorkerGlobalScope!=='undefined'){
    self.onmessage=({data:{device}})=>pollStatistics(device,snapshot=>self.postMessage(snapshot));
}
