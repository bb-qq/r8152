'use strict';

const $ = query => document.querySelector(query);
const embeddedPort = new URLSearchParams(location.search).get('port') || '';
document.body.classList.toggle('embedded', Boolean(embeddedPort));
const tabs = [t('Connection'),t('Power'),t('Performance'),t('Statistics'),t('Diagnostics')];
const names = {
    mac:t('MAC address'), mode:t('Speed and duplex'), mtu:'MTU', queue:t('TX queue length'), ring:t('RX ring size'),
    delay:t('RX interrupt coalescing'), wol:'Wake-on-LAN', eee:t('Energy Efficient Ethernet (EEE)'),
    eeeAdv:t('EEE modes'), control:t('USB power'), autosuspend_delay_ms:t('USB suspend delay'),
    wakeup:t('Allow USB wake-up'), rxPause:t('Receive PAUSE frames'), txPause:t('Send PAUSE frames'),
    debug:t('Driver message mask'), 'rx-checksumming':t('RX checksum offload'),
    'tx-checksum-ipv4':t('IPv4 TX checksum offload'),'tx-checksum-ipv6':t('IPv6 TX checksum offload'),
    'tx-scatter-gather':'Scatter-gather TX','tx-scatter-gather-fraglist':t('TX fragment lists'),
    'tx-tcp-segmentation':t('IPv4 TCP segmentation offload (TSO)'),'tx-tcp6-segmentation':t('IPv6 TCP segmentation offload (TSO)'),
    'generic-segmentation-offload':t('Generic segmentation offload (GSO)'),'generic-receive-offload':t('Generic receive offload (GRO)'),
    'rx-vlan-offload':t('RX VLAN offload'),'tx-vlan-offload':t('TX VLAN offload'),'tx-nocache-copy':t('TX copy without caching')
};
function linkModes(supported){
    return Object.entries(supported || {}).sort(([a],[b])=>parseInt(a)-parseInt(b));
}
function modeLabel(mode){
    const mbps=parseInt(mode);
    const rate=mbps>=1000?mbps/1000+' Gbps':mbps+' Mbps';
    return t(rate+(mode.endsWith('/Half')?', half duplex':', full duplex'));
}
const enabledMode=(mask,bit)=>(BigInt(mask)&BigInt(bit))!==0n;
const wol = [['p',t('Link state change')],['u',t('Unicast packet')],['m',t('Multicast packet')],
    ['b',t('Broadcast packet')],['g','Magic Packet']];
const forcedModes = ['10half','10full','100half','100full'];
function settingText(key,setting){
    if(key==='mode' || key==='eeeAdv'){
        if(forcedModes.includes(setting))return modeLabel(setting.replace(/(half|full)/,part=>part==='half'?'/Half':'/Full'));
        const modes=linkModes(key==='mode'?state.Supported:state.SupportedEEE);
        return modes.filter(([,bit])=>enabledMode(setting,bit)).map(([mode])=>modeLabel(mode)).join(', ') || setting;
    }
    if(key==='wol')return wol.filter(([flag])=>setting.includes(flag)).map(([,label])=>label).join(', ') || t('off');
    if(key==='control')return setting==='auto'?t('Auto suspend'):t('Always on');
    return {on:t('on'),off:t('off'),enabled:t('Enabled'),disabled:t('Disabled')}[setting] || setting;
}
let state, form = {}, active = 0, pendingUntil = 0, busy = false;
let stopStatistics, updatePolling, statsUpdatedAt, statsSampleTime;
const content = $('#content');
const selector=$('#adapter');
selector.setAttribute('aria-label',t('USB adapter'));
$('#link').textContent=t('Loading settings…');
$('#reload').title=t('Refresh');
$('#reload').setAttribute('aria-label',t('Refresh'));
$('nav').setAttribute('aria-label',t('Adapter settings'));

const changes = () => Object.fromEntries(Object.entries(form).filter(([k,v]) => v !== state.Current[k]));
const num = n => Number(n).toLocaleString(locale);
const speed = s => ({'5000Mb/s':t('5 Gbps'),'10000Mb/s':t('10 Gbps'),'1000Mb/s':t('1 Gbps'),'2500Mb/s':t('2.5 Gbps'),'100Mb/s':t('100 Mbps'),'10Mb/s':t('10 Mbps')}[s] || s);
function node(type, text, parent = content, className = '') {
    const el = document.createElement(type);
    el.className = className;
    if (text != null) el.textContent = text;
    parent.append(el);
    return el;
}
function action(parent, title, fn) {
    const el = node('button',title,parent,'flat');
    el.onclick = fn;
    return el;
}
function notice(message,error = false) {
    $('#notice').textContent = message;
    $('#notice').classList.toggle('error',error);
    if (message) $('main').scrollTop = 0;
}
function updateButtons() {
    const count = state ? Object.keys(changes()).length : 0;
    const pending = pendingUntil > 0;
    $('#summary').textContent = pending ? t('Reverting in ') + Math.max(0,Math.ceil((pendingUntil-Date.now())/1000)) + t(' s')
        : count ? t('Settings changed — ') + count : state ? (state.Device.Persistent ? t('Factory MAC address')+' · '+state.Factory.toUpperCase() : t('Temporary settings')) : '';
    selector.disabled=busy || pending || count>0;
    $('#cancel').disabled = $('#apply').disabled = busy || (!pending && !count);
    $('#reload').disabled = busy;
    $('#apply').textContent = pending ? t('Save') : t('Apply');
    $('#cancel').textContent = pending ? t('Revert') : t('Cancel');
    content.inert = busy || pending;
}
function edit(key,v) {
    form[key] = v;
    updateButtons();
}
function row(title,text) {
    const line = node('div',null,content,'row');
    node('span',title,line);
    return node('div',text,line);
}
function input(key,type,opts={}) {
    if (!(key in form)) return;
    const parent=row(names[key]);
    const control=node(type === 'select' ? 'select' : 'input',null,parent);
    if (type === 'select') {
        for (const [v,label] of opts) control.add(new Option(label,v));
    } else {
        control.type=type;
        Object.assign(control,opts);
    }
    control.setAttribute('aria-label',names[key]);
    control.value=form[key];
    control.oninput=()=>edit(key,control.value.trim().toLowerCase());
    return control;
}
function check(parent,title,on,change) {
    const label=node('label',null,parent,'check');
    const el=node('input',null,label);
    el.type='checkbox';el.checked=on;
    el.onchange=()=>change(el.checked);
    node('span',title,label);
    return el;
}
function toggle(parent,key,yes='on',no='off') {
    if (key in form) check(parent,names[key],form[key]===yes,on=>edit(key,on?yes:no));
}
function numeric(key,min,max,unit='') {
    const control=input(key,'number',{min,max,required:true});
    if (control) node('small',num(min)+' – '+num(max)+' '+unit,control.parentNode);
}
function heading(title){node('h2',title);}
function hint(text,warn=false){return node('p',text,content,warn?'hint warn':'hint');}
function choices(){return node('div',null,content,'choices');}
function connection(){
    row(t('Interface'),[state.Device.Name,state.Device.Bridge].filter(Boolean).join('  /  ')+'     '+(state.Address || t('No IPv4 address')));
    if(state.Device.Persistent && form.mac){
        const mac=input('mac','text',{maxLength:17,spellcheck:false,required:true});
        action(mac.parentNode,t('Factory default'),()=>{mac.value=state.Factory; edit('mac',state.Factory);});
        action(mac.parentNode,t('Random'),()=>{
            const bytes=crypto.getRandomValues(new Uint8Array(6));
            bytes[0]=(bytes[0]&252)|2;
            mac.value=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join(':');
            edit('mac',mac.value);
        });
    }else{
        row(names.mac,form.mac || '—');
        hint(t('No unique permanent MAC address. Settings are temporary and MAC editing is unavailable.'),true);
    }
    if(state.Device.Bridge)row(t('Bridge MAC address'),state.BridgeMAC || '—');
    numeric('mtu',1280,9000,t('bytes'));
    const modes=linkModes(state.Supported);
    if(form.mode && modes.length){
        heading(t('Speed and duplex'));
        const select=node('select',null,row(t('Link mode')));
        select.setAttribute('aria-label',t('Link mode'));
        select.add(new Option(t('Auto-negotiation'),'auto'));
        for(const [name] of modes){
            const forced=name.replace('baseT/','').toLowerCase();
            if(forcedModes.includes(forced))select.add(new Option(modeLabel(name),forced));
        }
        const all=String(modes.reduce((mask,[,bit])=>mask+bit,0));
        select.value=Number(form.mode)>0?'auto':form.mode;
        select.onchange=()=>{edit('mode',select.value==='auto'?all:select.value);render();};
        if(select.value==='auto'){
            modeChoices('mode',modes);
            action(content,t('Select all speeds'),()=>{edit('mode',all);render();});
        }
        if(state.Partner && parseInt(modes.at(-1)[0])>Math.max(...state.Partner.split(' ').map(name=>parseInt(name)))){
            hint(t('The link partner advertises a lower maximum speed. Keep at least one common speed enabled.'),true);
        }
    }
    if (state.Gateway) hint(t('This port is the default gateway. Check your backup connection before changing settings.'),true);
}
function modeChoices(key,modes){
    const group=choices();
    for(const [name,bit] of modes)check(group,modeLabel(name),enabledMode(form[key],bit),on=>{
        const mask=BigInt(form[key]), flag=BigInt(bit);
        edit(key,String(on?mask|flag:mask&~flag));
    });
}
function power(){
    const wakeModes=wol.filter(([flag])=>state.SupportedWOL.includes(flag));
    if((form.wol && wakeModes.length) || form.wakeup){
        heading(t('Wake-on-LAN'));
        const flags=choices();
        if(form.wol)for(const [flag,title] of wakeModes)check(flags,title,form.wol.includes(flag),on=>{
            edit('wol',wakeModes.map(([f])=>f).filter(f=>f===flag?on:form.wol.includes(f)).join('') || 'd');
        });
        toggle(content,'wakeup','enabled','disabled');
        hint(t('Clear all events to disable Wake-on-LAN. Waking the NAS also requires USB power during sleep.'));
    }
    heading(t('Power saving'));
    toggle(content,'eee');
    if(form.eeeAdv && Object.keys(state.SupportedEEE || {}).length){
        heading(names.eeeAdv);
        modeChoices('eeeAdv',linkModes(state.SupportedEEE));
    }
    if(form.eee)row(t('EEE status'),state.EEE.includes('inactive')?t('Enabled, inactive'):state.EEE.includes('active')?t('Active'):t('Disabled'));
    const usb=input('control','select',[['on',t('Always on')],['auto',t('Auto suspend')]]);
    if(usb==null)return;
    usb.onchange=()=>{
        edit('control',usb.value);
        if(usb.value==='auto' && +form.autosuspend_delay_ms<0)edit('autosuspend_delay_ms','2000');
        if(usb.value==='on' && 'autosuspend_delay_ms' in form)edit('autosuspend_delay_ms',state.Current.autosuspend_delay_ms);
        render();
    };
    if (form.control==='auto')numeric('autosuspend_delay_ms',0,3600000,t('ms'));
    hint(t('USB suspend applies only to this adapter. If the connection is unstable, keep USB power on.'));
}
function performanceSettings(){
    heading(t('Buffers and queues'));
    numeric('ring',10,4096);numeric('queue',1,100000);numeric('delay',0,524,t('µs'));
    if(form.rxPause || form.txPause)heading(t('Flow control'));
    const group=choices();toggle(group,'rxPause');toggle(group,'txPause');
    if(state.Pause)row(t('Negotiated RX / TX'),state.Pause.replaceAll('off',t('no')).replaceAll('on',t('yes')));
    heading(t('Network offloading'));
    const flags=choices();
    for(const key of Object.keys(names))if(key.includes('-'))toggle(flags,key);
    hint(t('Some options depend on each other. Check the active settings after applying changes.'));
}
const sampleClock=new Intl.DateTimeFormat(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3});
// Keep measurements independent of the canvas lifecycle inside the DSM window.
const trafficHistory={samples:[],previous:null};
const windowMs=60000;
function statisticsPlot(thermal,schedule){
    const chart=node('section',null,content,thermal?'traffic thermal':'traffic');
    const legend=node('div',null,chart,'traffic-legend');
    const series=thermal?[{key:'temperature',label:t('Adapter temperature'),color:'#cc690b'}]
        :[{key:'rx',label:t('Receive'),color:'#0075de'},{key:'tx',label:t('Transmit'),color:'#078260'}];
    for(const line of series){
        const label=node('span',line.label,legend,line.key);
        line.readout=node('strong','—',label);
    }
    node('span',t('Last minute'),legend,'period');
    const plot=node('div',null,chart,'traffic-plot');
    const canvas=node('canvas',null,plot);
    const tooltip=node('div',null,plot,'traffic-tooltip');
    tooltip.hidden=true;
    tooltip.setAttribute('role','tooltip');
    const sampleTime=node('div',null,tooltip);
    for(const line of series){
        const label=node('span',line.label,tooltip,line.key);
        line.sampleRate=node('strong',null,label);
    }
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label',thermal?t('Adapter temperature over the last 60 seconds'):t('Receive and transmit rates over the last 60 seconds'));
    const context=canvas.getContext('2d');
    const units=[t('bps'),t('Kbps'),t('Mbps'),t('Gbps')];
    const scale=rate=>Math.min(3,Math.floor(Math.log10(Math.max(1,rate))/3));
    const decimals=new Intl.NumberFormat(locale,{maximumFractionDigits:2});
    const format=thermal?celsius=>decimals.format(celsius)+' °C'
        :(rate,unit=scale(rate))=>decimals.format(rate/1000**unit)+' '+units[unit];
    const {samples}=trafficHistory;
    const left=88, top=10, paddingRight=5, paddingBottom=24;
    let cursor, lastSelection;
    let minimum=0, startMinimum=0, targetMinimum=0;
    let step=1, startStep=1, targetStep=1;
    let width=0, height=0, dashOffset=0, tipWidth, tipHeight;
    function showSample(point,pointX,pointY){
        if(point!==lastSelection){
            sampleTime.textContent=t('Sample at ')+point.clock;
            for(const line of series)line.sampleRate.textContent=format(point[line.key]);
            tooltip.hidden=false;
            tipWidth=tooltip.offsetWidth;
            tipHeight=tooltip.offsetHeight;
            lastSelection=point;
        }
        let tipX=pointX-tipWidth/2, tipY=pointY-tipHeight-10;
        if(tipY<0){
            tipX=pointX<width/2?pointX+10:pointX-tipWidth-10;
            tipY=Math.max(0,pointY-tipHeight/2);
        }
        tipX=Math.max(0,Math.min(tipX,width-tipWidth));
        tooltip.style.transform='translate('+Math.round(tipX)+'px,'+Math.round(tipY)+'px)';
    }
    function hideSample(){
        if(tooltip.hidden===false)tooltip.hidden=true;
        lastSelection=null;
    }
    function draw(viewEnd,progress){
        if(chart.hidden || width===0 || height===0)return;
        const latest=samples.at(-1);
        step=startStep+(targetStep-startStep)*progress;
        minimum=startMinimum+(targetMinimum-startMinimum)*progress;
        context.clearRect(0,0,width,height);
        context.fillStyle='#60748a';
        const unit=scale(4*step);
        const right=width-paddingRight, bottom=height-paddingBottom;
        const y=reading=>bottom-(bottom-top)*(reading-minimum)/(4*step);
        const x=time=>right-(right-left)*(viewEnd-time)/windowMs;
        context.textAlign='right';
        context.strokeStyle='#e1eaf4';
        context.beginPath();
        for(let i=0;i<=4;i++){
            const level=minimum+step*i;
            const label=thermal?format(Math.round(level)):i===0?'0':format(level,unit);
            if(latest)context.fillText(label,left-9,y(level)+4);
            context.moveTo(left,y(level));
            context.lineTo(right,y(level));
        }
        for(let i=0;i<=4;i++){
            const tick=left+(right-left)*i/4;
            context.moveTo(tick,top);
            context.lineTo(tick,bottom);
            context.textAlign=i===0?'left':i===4?'right':'center';
            if(width>=380 || i%2===0)context.fillText(i===4?t('Now'):'−'+(60-i*15)+t(' s'),tick,height-6);
        }
        context.stroke();
        if(latest==null){
            context.textAlign='center';
            context.fillText(t('Waiting for data…'),(left+right)/2,bottom/2);
            hideSample();
            return;
        }
        let selected;
        if(cursor>=left && cursor<=right){
            const hoverTime=viewEnd-(right-cursor)*windowMs/(right-left);
            let nearest=statsInterval*2;
            for(const point of samples){
                if(point.time<viewEnd-windowMs || point.time>viewEnd)continue;
                if(thermal && point.temperature==null)continue;
                const distance=Math.abs(point.time-hoverTime);
                if(distance<=nearest){
                    selected=point;
                    nearest=distance;
                }
            }
        }
        if(selected){
            const pointX=x(selected.time);
            showSample(selected,pointX,y(thermal?selected.temperature:Math.max(selected.rx,selected.tx)));
            context.beginPath();
            context.strokeStyle='#92a9c1';
            context.moveTo(pointX,top);
            context.lineTo(pointX,bottom);
            context.stroke();
        }else hideSample();
        context.save();
        context.beginPath();
        context.rect(left,0,right-left+4,bottom+4);
        context.clip();
        context.lineJoin='round';
        context.lineWidth=2;
        for(const line of series){
            context.strokeStyle=context.fillStyle=line.color;
            context.setLineDash(line.key==='tx'?[6,3]:[]);
            context.lineDashOffset=line.key==='tx'?dashOffset:0;
            context.beginPath();
            let before, edge;
            for(const point of samples){
                const reading=point[line.key];
                if(point.time>viewEnd){
                    if(before && point.breakBefore!==true && reading!=null){
                        const fraction=(viewEnd-before.time)/(point.time-before.time);
                        edge=before[line.key]+(reading-before[line.key])*fraction;
                        context.lineTo(right,y(edge));
                    }else edge=null;
                    break;
                }
                edge=reading;
                if(reading==null){
                    before=null;
                    continue;
                }
                if(before==null || point.breakBefore)context.moveTo(x(point.time),y(reading));
                else context.lineTo(x(point.time),y(reading));
                before=point;
            }
            context.stroke();
            context.beginPath();
            if(selected)context.arc(x(selected.time),y(selected[line.key]),3,0,Math.PI*2);
            else if(edge!=null)context.arc(right,y(edge),3,0,Math.PI*2);
            context.fill();
        }
        context.restore();
    }
    function updateScale(reset){
        const latest=samples.at(-1) ?? trafficHistory.previous;
        if(thermal){
            const readings=samples.map(point=>point.temperature).filter(Number.isFinite);
            const current=latest?latest.temperature:state.Temperature;
            if(current!=null)readings.push(current);
            chart.hidden=readings.length===0;
            if(chart.hidden){
                hideSample();
                return;
            }
            series[0].readout.textContent=current==null?'—':format(current);
            const low=Math.min(...readings), high=Math.max(...readings);
            targetStep=Math.max(2,Math.ceil((high-low+2)/4));
            targetMinimum=Math.floor((high+low)/2)-2*targetStep;
        }else{
            const peak=Math.max(4,...samples.map(point=>Math.max(point.rx,point.tx)));
            const base=10**Math.floor(Math.log10(peak/4));
            targetStep=base*[1,2,2.5,5,10].find(factor=>base*factor>=peak/4);
            for(const line of series)line.readout.textContent=samples.length?format(latest[line.key]):'—';
        }
        startStep=reset?targetStep:step;
        startMinimum=reset?targetMinimum:minimum;
    }
    function shiftDash(removed,next){
        const dx=(next.time-removed.time)*(width-paddingRight-left)/windowMs;
        const dy=(next.tx-removed.tx)*(height-paddingBottom-top)/(4*step);
        dashOffset=(dashOffset+Math.hypot(dx,dy))%9;
    }
    function clearSelection(){
        cursor=undefined;
        hideSample();
    }
    canvas.onpointermove=event=>{
        cursor=event.offsetY>=top && event.offsetY<=height-paddingBottom?event.offsetX:undefined;
        schedule();
    };
    canvas.onpointerleave=canvas.onpointercancel=()=>{cursor=undefined;schedule();};
    const resize=new ResizeObserver(()=>{
        if(canvas.clientWidth===0 || canvas.clientHeight===0)return;
        hideSample();
        width=canvas.clientWidth;
        height=canvas.clientHeight;
        const ratio=window.devicePixelRatio || 1;
        canvas.width=Math.round(width*ratio);
        canvas.height=Math.round(height*ratio);
        context.scale(ratio,ratio);
        context.font='11px "Open Sans","Segoe UI",Arial,sans-serif';
        schedule();
    });
    resize.observe(canvas);
    return {draw,updateScale,shiftDash,clearSelection,resetDash(){dashOffset=0;},disconnect(){resize.disconnect();}};
}
function trafficChart(paintCounters){
    const {samples}=trafficHistory;
    const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
    let frame, viewEnd, startEnd, paused=true;
    const rates=statisticsPlot(false,schedule);
    const temperature=statisticsPlot(true,schedule);
    function schedule(){
        if(paused===false && frame==null)frame=requestAnimationFrame(draw);
    }
    function draw(now){
        frame=null;
        const latest=samples.at(-1);
        // Scroll to the latest sample without extrapolating future traffic.
        const progress=latest && latest.time>=startEnd && reducedMotion.matches===false
            ? Math.min(1,Math.max(0,(now-statsSampleTime)/statsInterval)) : 1;
        if(latest){
            viewEnd=startEnd+Math.max(0,latest.time-startEnd)*progress;
        }
        paintCounters(progress);
        if(progress<1)schedule();
        rates.draw(viewEnd,progress);
        temperature.draw(viewEnd,progress);
    }

    function setPaused(hidden){
        paused=hidden;
        if(paused){
            rates.clearSelection();
            temperature.clearSelection();
            cancelAnimationFrame(frame);
            frame=null;
        }else schedule();
    }
    function updateScale(){
        rates.updateScale(viewEnd==null);
        temperature.updateScale(viewEnd==null);
    }
    if(samples.length)startEnd=samples.at(-1).time;
    updateScale();
    function appendSample(rx,tx,received,measured,temperature){
        const previous=trafficHistory.previous;
        if(previous && received<=previous.received)return;
        // NAS timestamps exclude response latency from the rate calculation.
        const elapsed=previous && (measured && previous.measured ? measured-previous.measured : received-previous.received);
        const time=previous && elapsed>0 ? previous.time+elapsed : received;
        const clock=sampleClock.format(measured || performance.timeOrigin+received);
        if(previous && (elapsed>=windowMs || rx<previous.rx || tx<previous.tx)){
            samples.length=0;
            viewEnd=undefined;
            rates.resetDash();
        }else if(previous && (elapsed<=0 || elapsed>6000)){
            // Resume with a new baseline, leaving a gap for the unobserved interval.
            viewEnd=undefined;
            startEnd=time;
            while(samples.length && samples[0].time<time-windowMs)samples.shift();
        }else if(previous){
            if(elapsed<100)return;
            const rxRate=(rx-previous.rx)*8000/elapsed, txRate=(tx-previous.tx)*8000/elapsed;
            if(samples.at(-1)?.time!==previous.time){
                samples.push({time:previous.time,rx:rxRate,tx:txRate,clock:previous.clock,temperature:previous.temperature,breakBefore:true});
            }
            samples.push({time,clock,rx:rxRate,tx:txRate,temperature});
            startEnd=Math.max(previous.time-statsInterval,viewEnd ?? previous.time);
            if(samples.at(-2).breakBefore)startEnd=previous.time;
            // Keep the dash pattern aligned as points leave the left edge.
            while(samples.length>2 && samples[1].time<startEnd-windowMs){
                const removed=samples.shift();
                rates.shiftDash(removed,samples[0]);
            }
        }
        trafficHistory.previous={time,received,measured,rx,tx,clock,temperature};
    }
    function sample(stats,received,measured,history){
        const rx=Number(stats.rx_bytes), tx=Number(stats.tx_bytes);
        if(stats.rx_bytes==='' || stats.tx_bytes==='' || Number.isFinite(rx+tx)===false)return paintCounters(1);
        if(history?.length && measured){
            const previous=trafficHistory.previous;
            if(samples.length===0 || previous?.measured==null || measured-previous.measured>=windowMs){
                samples.length=0;
                trafficHistory.previous=null;
                rates.resetDash();
            }
            for(const point of history){
                const age=measured-point.Time;
                const lastTime=trafficHistory.previous?.measured;
                if(age<statsInterval/2 || (lastTime!=null && point.Time-lastTime<statsInterval/2))continue;
                appendSample(point.RX,point.TX,received-age,point.Time,point.Temperature);
            }
            viewEnd=undefined;
        }
        appendSample(rx,tx,received,measured,state.Temperature);
        if(history?.length)startEnd=trafficHistory.previous.time;
        updateScale();
        schedule();
    }
    return {sample,setPaused,disconnect(){
        setPaused(true);
        rates.disconnect();
        temperature.disconnect();
    }};
}
function statistics(){
    const cells={};
    const integers=new Intl.NumberFormat(locale);
    const sizes=new Intl.NumberFormat(locale,{maximumFractionDigits:2});
    const byteUnits=[t('B'),t('KB'),t('MB'),t('GB'),t('TB'),t('PB'),t('EB')];
    function counterText(key,count){
        if(count==null || count==='')return '—';
        const exact=integers.format(count);
        if(key!=='rx_bytes' && key!=='tx_bytes')return exact;
        let size=Number(count), unit=0;
        while(size>=1000 && unit<byteUnits.length-1){
            size/=1000;
            unit++;
        }
        return exact+' ('+sizes.format(size)+'\u00a0'+byteUnits[unit]+')';
    }
    const transitions=[];
    const chart=trafficChart(progress=>{
        for(const change of transitions){
            const count=Math.round(change.from+(change.to-change.from)*progress);
            if(count!==change.shown){
                change.cell.textContent=counterText(change.key,count);
                change.shown=count;
            }
        }
        if(progress===1)transitions.length=0;
    });
    const table=node('table');
    const head=node('tr',null,table);
    for(const title of [t('Counter'),t('Receive'),t('Transmit')])node('th',title,head);
    for(const [key,label] of [['bytes',t('Bytes')],['packets',t('Packets')],['errors',t('Errors')],['dropped',t('Dropped')]]){
        const line=node('tr',null,table);node('td',label,line);
        for(const dir of ['rx','tx'])cells[dir+'_'+key]=node('td',null,line);
    }
    heading(t('Realtek counters'));
    const labels={rx_missed:t('Missed packets'),rx_crc_errors:t('CRC errors'),align_errors:t('Alignment errors'),rx_broadcast:t('Broadcast packets'),rx_multicast:t('Multicast packets'),rx_unicast:t('Unicast packets'),tx_aborted:t('Aborted transmissions'),tx_underrun:t('TX buffer underruns'),tx_single_collisions:t('Single collisions'),tx_multi_collisions:t('Multiple collisions')};
    const counters=node('dl',null,content,'realtek-counters');
    for(const [key,label] of Object.entries(labels)){
        const pair=node('div',null,counters);
        node('dt',label,pair);
        cells[key]=node('dd',null,pair);
    }
    const info=hint(t('Totals since the interface started. Polling interval: 500 ms.'));
    const timestamp=node('span','',info);
    let visible=false, stopPolling, checkDrag;
    function paint(previousStats,history){
        transitions.length=0;
        for(const [key,cell] of Object.entries(cells)){
            const count=state.Stats[key];
            const from=Number(previousStats?.[key]), to=Number(count);
            if(history==null && to>from && Number.isSafeInteger(to) && /_(bytes|packets|broadcast|multicast|unicast)$/.test(key)){
                transitions.push({key,cell,from,to});
                continue;
            }
            const text=counterText(key,count);
            if(cell.textContent!==text)cell.textContent=text;
        }
        if(previousStats)chart.sample(state.Stats,statsSampleTime,state.StatsTime,history);
        timestamp.classList.remove('warn');
        timestamp.textContent=t(' Updated at ')+sampleClock.format(statsUpdatedAt);
    }
    function receive(response){
        if(busy || pendingUntil || table.isConnected===false)return;
        try{
            const snapshot=adapterState(response);
            const previousStats=state.Stats;
            state.Stats=snapshot.Stats;
            state.StatsTime=snapshot.StatsTime;
            state.Temperature=snapshot.Temperature;
            state.Details['-S']=snapshot.Details['-S'];
            statsUpdatedAt=new Date(snapshot.StatsTime || response.receivedAt);
            statsSampleTime=response.receivedAt-performance.timeOrigin;
            paint(previousStats,snapshot.Traffic);
        }catch(error){
            timestamp.classList.add('warn');
            timestamp.textContent=t(' Last data at ')+sampleClock.format(statsUpdatedAt)+'. '+error.message;
        }
    }
    function startPolling(){
        const device={Name:state.Device.Name,Index:state.Device.Index};
        try{
            const worker=new Worker('api.js?v=@VERSION@');
            worker.onmessage=event=>receive(event.data);
            worker.onerror=()=>{
                worker.terminate();
                stopPolling=pollStatistics(device,receive);
            };
            worker.postMessage({device});
            return ()=>{
                worker.onmessage=worker.onerror=null;
                worker.terminate();
            };
        }catch{
            return pollStatistics(device,receive);
        }
    }
    function dragging(){
        const iframe=window.frameElement;
        return iframe!=null && window.parent.Ext?.dd?.DragDropMgr?.dragCurrent?.win?.el?.dom?.contains(iframe)===true;
    }
    function updateVisibility(){
        if(table.isConnected===false)return;
        clearTimeout(checkDrag);
        const moving=visible===false && dragging();
        if(moving)checkDrag=setTimeout(updateVisibility,statsInterval);
        const hidden=document.hidden || (visible===false && moving===false);
        chart.setPaused(hidden);
        if(hidden || busy || pendingUntil){
            stopPolling?.();
            stopPolling=null;
        }else if(stopPolling==null)stopPolling=startPolling();
    }
    // DSM can hide the iframe without triggering visibilitychange in its document.
    const observer=new IntersectionObserver(entries=>{
        visible=entries.at(-1).isIntersecting;
        updateVisibility();
    });
    paint();
    updatePolling=updateVisibility;
    observer.observe(document.body);
    document.addEventListener('visibilitychange',updateVisibility);
    stopStatistics=()=>{
        updatePolling=null;
        clearTimeout(checkDrag);
        stopPolling?.();
        chart.disconnect();
        observer.disconnect();
        document.removeEventListener('visibilitychange',updateVisibility);
    };
}
function diagnostics(){
    row(t('Driver'),'r8152 '+state.Driver);
    row('USB',state.Device.USBID+' · '+state.USBRate+t(' Mbps · ')+({active:t('Active'),suspended:t('Suspended'),suspending:t('Suspending'),resuming:t('Resuming')}[state.Power] || state.Power));
    row(t('Bus'),state.Bus);
    row(t('Factory MAC address'),state.Factory || '—');
    row(t('Advertised by adapter'),state.Advertised || '—');
    row(t('Advertised by link partner'),state.Partner || t('No data'));
    numeric('debug',0,65535);
    heading(t('Saved settings'));
    const entries=Object.entries(state.Saved || {});
    if(entries.length){
        for(const [key,setting] of entries)row(names[key],settingText(key,setting));
        action(content,t('Delete profile'),()=>{if(confirm(t('Stop restoring settings on reconnect? Current settings will remain in effect until you disconnect the adapter.')))load('forget');});
    }else hint(t('No saved changes yet.'));
    const labels={'':t('Link status'),'-i':t('Driver version'),'-a':t('Flow control'),'-g':t('Receive ring'),'-c':t('Interrupt coalescing'),'-k':t('Adapter features'),'-S':t('All counters'),'--show-eee':t('Power saving')};
    for(const [arg,raw] of Object.entries(state.Details)){
        const block=node('details');node('summary',labels[arg],block);node('pre',raw,block);
    }
}
function render(){
    stopStatistics?.();
    stopStatistics=null;
    content.replaceChildren();
    $('main').scrollTop=0;
    document.querySelectorAll('nav button').forEach((el,i)=>el.setAttribute('aria-current',String(i===active)));
    [connection,power,performanceSettings,statistics,diagnostics][active]();
    updateButtons();
}
function adapterState({networkError,httpStatus,result}){
    if(networkError)throw Error(t('Network error. Check your connection to DSM.'));
    if(httpStatus!=null)throw Error(t('DSM returned HTTP ')+httpStatus);
    if(result==null)throw Error(t('Could not read the DSM response.'));
    if(result.Error)throw Error(serviceMessage(result.Error));
    return result.State;
}
function showAdapters(){
    selector.replaceChildren();
    for(const device of state.Devices)selector.add(new Option(device.Name+' · '+device.Product,device.Name));
    selector.value=state.Device.Name;
    selector.hidden=state.Devices.length<2;
    $('#product').hidden=selector.hidden===false;
    $('#product').textContent=state.Device.Product;
}
selector.onchange=()=>load('status',false,selector.value);
async function load(action='status',keep=false,selected=''){
    if(busy)return;
    busy=true;updateButtons();updatePolling?.();
    if(action==='apply')notice(t('Applying settings. DHCP renewal may take a few seconds after a MAC address change.'));
    try{
        const device=action==='status'?{Name:embeddedPort || selected || state?.Device.Name || ''}:state.Device;
        let response=await adapterRequest(action,device,action==='apply'?changes():{});
        if(action==='status' && embeddedPort==='' && selected==='' && response.result?.Error && state){
            response=await adapterRequest('status',{Name:''});
        }
        const snapshot=adapterState(response);
        const same=state?.Device.Index===snapshot.Device.Index;
        const edits=keep && same?changes():{};
        if(same===false){
            trafficHistory.samples.length=0;
            trafficHistory.previous=null;
        }
        state=snapshot;
        showAdapters();
        statsUpdatedAt=new Date(snapshot.StatsTime || Date.now());
        statsSampleTime=performance.now();
        form={...state.Current,...edits};
        pendingUntil=state.Pending?Date.now()+state.Pending*1000:0;
        $('#port').textContent=state.Device.Name+' · '+(state.Address || t('No IPv4 address'));
        const linked=state.Link==='yes';
        $('#link').className=linked?'up':'down';
        $('#link').textContent=linked?speed(state.Speed)+(state.Duplex==='Full'?t(' · full duplex'):t(' · half duplex')):t('Disconnected');
        notice(pendingUntil?t('Check your connection. Save changes before the countdown ends or the service will restore the previous settings.'):serviceMessage(state.Notice));
        render();
    }catch(error){
        if(state)selector.value=state.Device.Name;
        notice(error.message+(action==='apply'?t(' If the connection drops, refresh the window in 90 seconds.'):''),true);
        if(!state)$('#link').textContent=t('No data');
    }finally{busy=false;updateButtons();updatePolling?.();}
}
tabs.forEach((label,i)=>{
    const tab=node('button',label,$('nav'));
    tab.onclick=()=>{if(state){active=i;render();}};
});
$('#reload').onclick=()=>load('status',Boolean(state));
$('#cancel').onclick=()=>{
    if(pendingUntil){load('rollback');return;}
    form={...state.Current};notice('');render();
};
$('#apply').onclick=()=>{
    if(pendingUntil){load('confirm');return;}
    const diff=changes();
    if(form.mode==='0' || form.eeeAdv==='0')return notice(t('Select at least one link speed.'),true);
    if('mac' in diff && (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(form.mac) || (parseInt(form.mac.slice(0,2),16)&1) || form.mac==='00:00:00:00:00:00'))return notice(t('Enter a unicast MAC address in the format 02:12:34:56:78:9a.'),true);
    if($('#content input:invalid'))return $('#content input:invalid').reportValidity();
    const message=Object.entries(diff).map(([key,setting])=>names[key]+' — '+settingText(key,setting)).join('\n');
    if(confirm(message+'\n\n'+t('The USB LAN connection may drop. Confirm the settings within 90 seconds of applying them.')))load('apply');
};
setInterval(()=>{
    if(!pendingUntil || busy)return;
    updateButtons();
    if(Date.now()>pendingUntil+1200){pendingUntil=0;load();}
},1000);
load();
