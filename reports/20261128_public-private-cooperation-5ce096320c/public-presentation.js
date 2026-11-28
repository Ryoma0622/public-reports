/* Shared HTML / Markdown / private-book presentation player and job recovery. */
(() => {
  'use strict';
  const staticReader=document.currentScript?.hasAttribute('data-static-player');
  const config=staticReader?{}:(window.EXPLAINER_PRESENTATIONS||window.EXPLAINER_REPORT_AUDIO||{});
  const base=config.apiBase||'';
  const styles=document.currentScript?.dataset.presentationStyles;
  const styleURL=styles?new URL(styles,document.baseURI).href:base+'/presentations/presentation.css'+(document.currentScript?.src ? new URL(document.currentScript.src).search : '');
  const iconPaths={pause:'M8 4v16M16 4v16',rewind:'m8 3-5 5 5 5M3 8h10a7 7 0 1 1-6 11',advance:'m16 3 5 5-5 5M21 8H11a7 7 0 1 0 6 11',script:'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5',fullscreen:'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5',minimize:'M5 12h14',expand:'M13 4h7v7m0-7-7 7M11 20H4v-7m0 7 7-7',move:'M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4',collapse:'M20 4l-7 7m0-6v6h6M4 20l7-7m0 6v-6H5',slides:'M3 3h18v14H3zM8 22l4-5 4 5M12 3V1',videoView:'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM10 9l5 3-5 3z',prev:'m15 6-6 6 6 6',next:'m9 6 6 6-6 6',close:'m6 6 12 12M6 18 18 6',create:'M12 5v14M5 12h14',download:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',video:'m9 5 12 7-12 7z',refresh:'M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-2l2 3M4 16l2 3a7 7 0 0 0 12-2',check:'m5 12 4 4L19 6',clock:'M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',warning:'M12 8v5m0 4h.01M10.3 3.9 1.8 18.6A1.6 1.6 0 0 0 3.2 21h17.6a1.6 1.6 0 0 0 1.4-2.4L13.7 3.9a2 2 0 0 0-3.4 0'};
  const icon=name=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.innerHTML=`<path d="${iconPaths[name]}"/>`;return svg;};
  const el=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};
  function button(label,name,onClick,text=false){const node=el('button','presentation-button');node.type='button';node.title=label;node.setAttribute('aria-label',label);node.append(icon(name));if(text)node.append(el('span','',label));node.onclick=onClick;return node;}
  function css(doc){if(doc.querySelector('[data-presentation-css]'))return;const link=doc.createElement('link');link.rel='stylesheet';link.href=styleURL;link.dataset.presentationCss='';doc.head.append(link);}
  css(document);
  async function request(url, options) {
    const response = await fetch(url, options);
    let data;
    try {
      data = await response.json();
    } catch {
      const message = options?.method === 'POST'
        ? '受付結果を確認できませんでした。画面を開き直して生成状況を確認してください。'
        : 'スライド資料を読み込めませんでした。';
      throw new Error(`${message}（HTTP ${response.status}）`);
    }
    if (!response.ok) throw new Error(data?.detail || 'スライド資料を読み込めませんでした。');
    return data;
  }
  function safeAsset(path,url){if(typeof path!=='string'||!path||/^(?:[a-z]+:|\/|\\)/i.test(path)||path.split('/').includes('..')||path.includes('\\'))throw Error('資料のファイル参照が不正です。');const result=new URL(path,url);if(result.origin!==location.origin||!result.pathname.startsWith(new URL('.',url).pathname))throw Error('資料の保存先が不正です。');return result.href;}
  async function imageDeckURL(deckURL){
    const response=await fetch(deckURL,{mode:'same-origin'});
    if(!response.ok)throw Error('画像版スライドを読み込めませんでした。');
    const doc=new DOMParser().parseFromString(await response.text(),'text/html');
    const policy=doc.querySelector('meta[http-equiv="Content-Security-Policy" i]');
    const localImages=/\bimg-src 'self' data:(?=;|$)/;
    if(!policy||!localImages.test(policy.content))return deckURL;
    // Sandboxed WebKit frames have an opaque origin. Name the deck's image
    // directory explicitly and keep its script and origin isolation intact.
    const directory=(staticReader?new URL('.',deckURL).href:safeAsset('images/',deckURL)).replaceAll(';','%3B');
    for(const image of doc.querySelectorAll('img[src]')){
      const src=image.getAttribute('src');
      if(!src.startsWith('data:'))image.src=safeAsset(src,deckURL);
    }
    policy.content=policy.content.replace(localImages,()=>`img-src ${directory} data:`);
    const html='<!doctype html>'+doc.documentElement.outerHTML;
    return new URL(URL.createObjectURL(new Blob([html],{type:'text/html'})));
  }
  const time=value=>`${Math.floor(value/60)}:${String(Math.floor(value%60)).padStart(2,'0')}`;
  const finiteCost=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
  function usageValues(row){const raw=row.usage||{};return{input:row.input_tokens??raw.input_tokens??raw.prompt_tokens,output:row.output_tokens??raw.output_tokens??raw.completion_tokens,cached:row.cached_tokens??raw.cached_input_tokens??raw.cached_tokens,cost:[row.cost_usd,raw.cost_usd,raw.estimated_cost_usd,raw.cost].find(finiteCost),duration:row.duration_seconds};}
  function billingGroup(row){
    const raw=row.usage||{},path=row.billing_path||raw.billing_path;
    if(path&&path!=='unknown')return path==='chatgpt-subscription'?'chatgpt':'other';
    const provider=row.provider||raw.provider,model=row.model||raw.model||'';
    if(/chatgpt/i.test(provider||'')||model.startsWith('chatgpt/'))return 'chatgpt';
    if(provider||usageValues(row).cost===0)return 'other';
    return 'unknown';
  }
  function costTotal(rows,all=false){
    let amount=0,known=0,unknown=0,unclassified=0;
    for(const row of rows){const group=billingGroup(row),cost=usageValues(row).cost;
      if(!all&&group==='chatgpt')continue;
      if(!all&&group==='unknown'){unknown++;unclassified++;continue;}
      if(finiteCost(cost)){amount+=cost;known++;}else unknown++;
    }
    return {amount,known,unknown,unclassified,complete:rows.length>0&&unknown===0};
  }
  function costAmount(value){
    const amount=el('span','',window.AICurrency?.format(value)??('$'+value.toFixed(6)));
    amount.dataset.aiCostUsd=String(value);
    return amount;
  }
  function appendCostTotal(node,total){
    if(!total.known&&!total.complete){
      node.append(total.unknown?`未取得（${total.unknown}工程）`:'未取得');
      return;
    }
    node.append(costAmount(total.amount));
    if(total.unknown)node.append(` ＋ 未取得 ${total.unknown}工程`);
  }
  const isSlideImage=row=>/^(?:スライド画像|画像スライド)\s*\d+$/.test(row.stage)||Array.isArray(row.usage?.images)&&row.usage.images.length>0;
  function imageCosts(rows,usageRecord){
    if(!rows.length)return null;
    const details=el('details','presentation-image-breakdown'),records=el('div','presentation-usage-records');
    const slides=new Set();
    for(const row of rows){
      const images=row.usage?.images;
      if(!Array.isArray(images)||!images.length){
        slides.add(row.stage);records.append(usageRecord(row));continue;
      }
      for(const image of images){
        const stage='スライド画像 '+image.slide,receipt=image.receipt||{};
        slides.add(stage);
        records.append(usageRecord({stage:stage+(image.status==='rejected'?'（不採用）':''),model:receipt.model||row.model,
          tier:receipt.pricing_tier||row.tier,cost_kind:row.cost_kind,cost_usd:receipt.estimated_cost_usd,usage:receipt.raw_usage}));
      }
      if(row.note)records.append(el('p','presentation-note',row.note));
    }
    details.append(el('summary','','画像ごとの内訳'),records);
    // Batch records already include their individual receipts in the stored total.
    const group=el('section','presentation-image-group');
    group.append(el('strong','',`スライド画像の生成費（${slides.size}枚）`));
    const amount=el('p','presentation-image-total');appendCostTotal(amount,costTotal(rows,true));
    group.append(amount,details);return group;
  }
  function renderCostSummary(rows,shared){
    const outside=costTotal(rows),all=costTotal(rows,true),summary=el('section','presentation-cost-summary');summary.setAttribute('aria-label','生成コスト合計');
    const header=el('div','presentation-cost-heading'),select=el('select');
    select.setAttribute('aria-label','生成コストの表示通貨');select.dataset.aiCurrency='';
    select.append(new Option('米ドル','USD'),new Option('日本円','JPY'));
    const costLabel=el('p','presentation-cost-label','生成コスト（ChatGPT枠以外）');
    header.append(costLabel,select);summary.append(header);
    const main=el('strong','presentation-cost-total'),overall=el('p','presentation-cost-all','全工程（ChatGPT枠のAPI換算を含む）：');
    appendCostTotal(main,outside);appendCostTotal(overall,all);
    const rate=el('p','presentation-note');rate.dataset.aiCurrencyNote='';rate.setAttribute('role','status');
    summary.append(main,overall,rate);
    select.disabled=true;
    import(base+'/chat/currency.js').then(currency=>{
      currency.initCurrency(base);
      select.disabled=false;
    }).catch(()=>{rate.textContent='通貨設定を読み込めませんでした。';});
    const note=['API料金換算の概算。月額料金・実請求額とは別です。'];
    if(shared)note.push('元資料と共通の工程を含みます。');
    if(outside.unclassified)note.push(`課金経路が未取得の${outside.unclassified}工程は主合計に未算入です。`);
    summary.append(el('p','presentation-note',note.join('')));return summary;
  }
  const mounted=new Map(),loading=new WeakMap(),listeners=new WeakMap();
  function followNarration(data, video, cueAt, onPlayback, listen, signal) {
    const revision=data.audio_source?.audio_sha256;
    if(data.audio_source?.kind!=='existing'||!revision||!data.slides.some(s=>Number.isFinite(s.start)))return null;
    const reportId=window.EXPLAINER_LIBRARY_FAVORITE?.id||config.id;
    const root=new URL(base+'/',location.origin);
    let queue;
    try { queue=window.top.ExplainerAudioQueue; } catch {}
    const recordings=[...document.querySelectorAll('audio')];
    if(queue?.player&&!recordings.includes(queue.player))recordings.unshift(queue.player);
    const hashes=new Map();
    let owner=null, previewSeek=null;
    let playing=false;
    function playback(active){
      if(playing===active)return;
      playing=active;onPlayback(active);
    }
    const mirroredAudio=new WeakMap();
    function matches(audio) {
      if(audio.dataset.explainerAudioProxy || (audio===queue?.player&&queue.current()?.id!==reportId))return false;
      const src=audio.getAttribute('src')||audio.querySelector('source')?.getAttribute('src');
      if(!src)return false;
      const url=new URL(src,audio.ownerDocument.baseURI);
      if(url.origin!==root.origin||!url.pathname.startsWith(root.pathname))return false;
      if(staticReader)return (audio.dataset.publicAudioRevision||audio.querySelector('source')?.dataset.publicAudioRevision)===revision;
      const version=url.searchParams.get('v');
      if(/^[a-f0-9]{8,64}$/.test(version||''))return revision.startsWith(version);
      // Older report players and library entries can have an unversioned URL.
      if(!hashes.has(url.href)&&reportId) {
        hashes.set(url.href,null);
        const src=url.pathname.slice(root.pathname.length);
        request(base+'/api/audio-mapping?'+new URLSearchParams({id:reportId,src}),{signal})
          .then(result=>{hashes.set(url.href,result.audio_sha256);if(!signal.aborted)refresh();})
          .catch(()=>{});
      }
      return hashes.get(url.href)===revision;
    }
    const matching=()=>recordings.find(a=>!a.paused&&matches(a))||recordings.find(matches);
    function seek(media,seconds,tolerance=0.12) {
      if(!media||!Number.isFinite(seconds)||Math.abs(media.currentTime-seconds)<=tolerance)return;
      if(media===video)previewSeek=seconds;
      else mirroredAudio.set(media,seconds);
      media.currentTime=seconds;
    }
    function fromAudio(audio,event) {
      if(!matches(audio)){if(audio===owner)playback(false);return;}
      if(event==='seeked'&&Math.abs(audio.currentTime-(mirroredAudio.get(audio)??-1))<=0.12){
        mirroredAudio.delete(audio);return;
      }
      if(event==='play') {
        if(video&&!video.paused){const position=video.currentTime;video.pause();seek(audio,position);}
        owner=audio;
      } else if(video&&owner===video&&!video.paused){
        if(event==='seeked')seek(video,audio.currentTime);
        return;
      }
      if(audio.paused&&owner!==audio&&event!=='seeked')return;
      owner=audio;
      playback(!audio.paused&&!audio.ended);
      const changed=cueAt(audio.currentTime);
      // The MP4 contains still slides. Only seek its paused preview when needed.
      if(video?.readyState>=1)seek(video,audio.currentTime,event==='timeupdate'&&!changed?0.9:0.12);
    }
    function refresh(){
      const audio=matching();
      if(audio&&(!audio.paused||audio.currentTime>0)&&(!video||video.paused))fromAudio(audio,audio.paused?'seeked':'play');
    }
    for(const audio of recordings)
      for(const type of ['play','timeupdate','seeked','pause','ended','emptied','loadedmetadata'])
        listen(audio,type,()=>fromAudio(audio,type));
    if(video) {
      listen(video,'play',()=>{
        const audio=matching();
        if(audio&&owner===audio)seek(video,audio.currentTime);
        owner=video;playback(false);
        if(audio){audio.pause();video.playbackRate=audio.playbackRate;}
      });
      listen(video,'seeked',()=>{
        const mirrored=previewSeek!==null&&Math.abs(video.currentTime-previewSeek)<0.15;
        previewSeek=null;
        if(!mirrored)seek(matching(),video.currentTime);
      });
      for(const type of ['timeupdate','pause','ended'])listen(video,type,()=>{
        if(owner===video)seek(matching(),video.currentTime,type==='timeupdate'?1:0.12);
      });
      listen(video,'loadedmetadata',refresh);
    }
    refresh();
    return {
      jump(seconds){const audio=matching();if(audio)seek(audio,seconds);},
      followsAudio(){return owner&&owner!==video&&matches(owner)&&!owner.paused;}
    };
  }

  function floatingVideo(stage,video,listen,signal,expandSlides) {
    let outside=false, minimized=false, floating=false, narrating=false;
    const shrink=button('動画を縮小','minimize',()=>{minimized=true;update();restore.focus({preventScroll:true});});
    const restore=button('動画を小窓に戻す','videoView',()=>{minimized=false;update();shrink.focus({preventScroll:true});});
    shrink.classList.add('presentation-shrink');restore.classList.add('presentation-restore');
    // A separate handle leaves the native video controls and slide iframe interactive.
    let drag=null, suppressClick=false;
    const surface=()=>stage.querySelector('video:not([hidden]),iframe:not([hidden])');
    function position(right,bottom){
      stage.style.setProperty('--mini-user-right',right);
      stage.style.setProperty('--mini-user-bottom',bottom);
    }
    const move=button('小窓を移動（ドラッグ、または押して四隅に移動）','move',event=>{
      if(suppressClick&&event.detail)return;
      const rect=surface().getBoundingClientRect();
      const onRight=rect.left+rect.width/2>=innerWidth/2;
      const atBottom=rect.top+rect.height/2>=innerHeight/2;
      position(atBottom?'100vw':'0px',onRight?'0px':'100dvh');
    });
    move.classList.add('presentation-move');
    listen(move,'pointerdown',event=>{
      if(event.button!==0||!event.isPrimary)return;
      const style=getComputedStyle(surface());
      drag={id:event.pointerId,x:event.clientX,y:event.clientY,right:parseFloat(style.right),bottom:parseFloat(style.bottom),moved:false};
      suppressClick=false;move.setPointerCapture(event.pointerId);
    });
    listen(move,'pointermove',event=>{
      if(drag?.id!==event.pointerId)return;
      const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
      if(!drag.moved&&Math.hypot(dx,dy)<5)return;
      drag.moved=true;
      position((drag.right-dx)+'px',(drag.bottom-dy)+'px');
    });
    function endDrag(event){
      if(drag?.id!==event.pointerId)return;
      suppressClick=drag.moved;drag=null;
    }
    for(const type of ['pointerup','pointercancel','lostpointercapture'])listen(move,type,endDrag);
    const resize=button('小窓を拡大','expand',()=>{
      const large=stage.dataset.size!=='large';
      stage.dataset.size=large?'large':'normal';
      const label=large?'標準サイズに戻す':'小窓を拡大';
      resize.title=label;resize.setAttribute('aria-label',label);
      resize.replaceChildren(icon(large?'collapse':'expand'));
    });
    const controls=el('div','presentation-mini-controls');
    controls.setAttribute('role','group');controls.setAttribute('aria-label','小窓の操作');
    controls.append(move,resize,button('スライドを横画面で拡大','fullscreen',expandSlides),shrink);stage.append(controls,restore);
    function update() {
      floating=outside&&(narrating||(!video?.ended&&(video&&!video.paused||floating)));
      if(!floating)minimized=false;
      stage.dataset.float=floating?(minimized?'minimized':'mini'):'inline';
      controls.hidden=!floating||minimized;
      restore.hidden=!floating||!minimized;
    }
    const observer=new IntersectionObserver(([entry])=>{
      outside=!entry.isIntersecting&&entry.boundingClientRect.bottom<=0;
      update();
    });
    observer.observe(stage);
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
    if(video)for(const type of ['play','ended','emptied'])listen(video,type,update);
    update();
    return active=>{
      narrating=active;
      if(!active&&(!video||video.paused))floating=false;
      update();
    };
  }

  function landscapeAudio(screen,view,dialog,media,queue){
    const area=el('div','presentation-audio-area'),bar=el('div','presentation-audio-bar');
    bar.setAttribute('role','group');bar.setAttribute('aria-label','音声の再生操作');
    let x=.5,y=1,drag=null,dragged=false;
    function position(nextX,nextY){
      x=Math.max(0,Math.min(1,nextX));y=Math.max(0,Math.min(1,nextY));
      bar.style.setProperty('--audio-x',x*100+'%');bar.style.setProperty('--audio-y',y*100+'%');
    }
    const move=button('音声バーを移動（ドラッグ、または押して上下を切り替え）','move',event=>{
      if(!dragged||!event.detail)position(x,y>.5?0:1);
    });
    move.classList.add('presentation-audio-move');
    move.onpointerdown=event=>{
      if(event.button!==0||!event.isPrimary)return;
      dragged=false;
      drag={id:event.pointerId,x,y,left:event.clientX,top:event.clientY,rotated:getComputedStyle(view).transform!=='none'};
      move.setPointerCapture(event.pointerId);
    };
    move.onpointermove=event=>{
      if(!drag||event.pointerId!==drag.id)return;
      const dx=event.clientX-drag.left,dy=event.clientY-drag.top;
      if(!dragged&&Math.hypot(dx,dy)<4)return;
      dragged=true;
      position(drag.x+(drag.rotated?dy:dx)/Math.max(1,area.clientWidth-bar.offsetWidth),
               drag.y+(drag.rotated?-dx:dy)/Math.max(1,area.clientHeight-bar.offsetHeight));
    };
    move.onlostpointercapture=()=>{drag=null;};
    const toggle=button('音声を一時停止','pause',async()=>{
      if(!media.paused){media.pause();return;}
      try{await media.play();}catch{toggle.title='音声を再生できませんでした。もう一度押してください。';}
    });
    const seek=el('input');seek.type='range';seek.min='0';seek.step='0.1';seek.setAttribute('aria-label','音声の再生位置');
    const seekTo=seconds=>{if(Number.isFinite(media.duration))media.currentTime=Math.min(media.duration,Math.max(0,seconds));};
    seek.oninput=()=>seekTo(Number(seek.value));
    const back=button('10秒戻す','rewind',()=>seekTo(media.currentTime-10));
    const forward=button('10秒進める','advance',()=>seekTo(media.currentTime+10));
    for(const control of [back,forward])control.append(el('span','presentation-audio-ten','10'));
    const rate=el('button','presentation-button presentation-audio-rate');rate.type='button';
    rate.onclick=()=>{
      const next=[1,1.25,1.5,1.75,2].find(n=>n>media.playbackRate)||1;
      const inline=media.closest('figure[data-markdown-audio]')?.querySelector('.markdown-audio-rate');
      if(queue?.player===media&&queue.setRate)queue.setRate(next);
      else if(inline)inline.click();
      else {media.defaultPlaybackRate=next;media.playbackRate=next;}
    };
    const clock=el('span','presentation-audio-clock');
    function paint(){
      const label=media.paused?'音声を再生':'音声を一時停止';
      if(toggle.title!==label){
        toggle.title=label;toggle.setAttribute('aria-label',label);toggle.replaceChildren(icon(media.paused?'video':'pause'));
      }
      const duration=Number.isFinite(media.duration)?media.duration:0;
      seek.disabled=back.disabled=forward.disabled=duration<=0;
      seek.max=String(duration);seek.value=String(media.currentTime||0);
      const elapsed=time(media.currentTime||0)+' / '+(duration?time(duration):'–:––');
      if(clock.textContent!==elapsed)clock.textContent=elapsed;
      seek.setAttribute('aria-valuetext',clock.textContent);
      const speed=media.playbackRate+'×';
      if(rate.textContent!==speed){
        rate.textContent=speed;rate.title='再生速度 '+speed;rate.setAttribute('aria-label',rate.title);
      }
    }
    const binding=new AbortController();
    for(const type of ['timeupdate','loadedmetadata','durationchange','seeked','play','pause','ratechange','ended','emptied']){
      media.addEventListener(type,paint,{signal:binding.signal});
    }
    dialog.addEventListener('close',()=>binding.abort(),{once:true});
    bar.addEventListener('click',event=>event.stopPropagation());
    bar.append(move,back,toggle,forward,rate,seek,clock);area.append(bar);screen.append(area);paint();
  }

  function landscapeScript(stage,view){
    const panel=el('section','presentation-landscape-script');
    panel.hidden=true;panel.setAttribute('aria-label','現在のスライドの原稿');
    const grip=el('div','presentation-script-grip');
    grip.tabIndex=0;grip.setAttribute('role','slider');
    grip.title='ドラッグして原稿の高さを調整';
    grip.setAttribute('aria-label','原稿の高さ');
    grip.setAttribute('aria-orientation','vertical');
    grip.setAttribute('aria-valuemin','25');grip.setAttribute('aria-valuemax','100');
    const body=el('div','presentation-script-body');body.tabIndex=0;
    const tools=el('div','presentation-script-tools');
    const sizes=el('div','presentation-script-sizes');
    sizes.setAttribute('role','group');sizes.setAttribute('aria-label','原稿の文字サイズ');
    const fontKey='presentation-script-font-px';
    let fontSize=10;
    try{
      const saved=Number(localStorage.getItem(fontKey));
      if(Number.isInteger(saved)&&saved>=8&&saved<=28)fontSize=saved;
    }catch{}
    const smaller=fontButton('原稿の文字を小さく','A−',-2);
    const larger=fontButton('原稿の文字を大きく','A＋',2);
    function fontButton(label,text,step){
      const control=el('button','',text);
      control.type='button';control.title=label;control.setAttribute('aria-label',label);
      control.onclick=()=>{
        fontSize=Math.max(8,Math.min(28,fontSize+step));
        updateFont();try{localStorage.setItem(fontKey,String(fontSize));}catch{}
      };
      return control;
    }
    function updateFont(){
      body.style.fontSize=fontSize+'px';
      smaller.disabled=fontSize<=8;larger.disabled=fontSize>=28;
    }
    updateFont();
    sizes.append(smaller,larger);tools.append(grip,sizes);
    panel.append(tools,body);stage.append(panel);
    let height=40,drag=null;
    function resize(value){
      height=Math.max(25,Math.min(100,Math.round(value)));
      panel.style.height=height+'%';
      grip.setAttribute('aria-valuenow',String(height));
      grip.setAttribute('aria-valuetext',height+'%');
    }
    resize(height);
    grip.addEventListener('keydown',event=>{
      const values={ArrowUp:height+5,ArrowDown:height-5,Home:25,End:100};
      if(Object.hasOwn(values,event.key)){event.preventDefault();resize(values[event.key]);}
    });
    grip.addEventListener('pointerdown',event=>{
      if(!event.isPrimary||event.button!==0)return;
      // In the rotated portrait view, slide-up is screen-right.
      const rotated=getComputedStyle(view).transform!=='none';
      drag={rotated,start:rotated?event.clientX:-event.clientY,height};
      grip.setPointerCapture(event.pointerId);
    });
    grip.addEventListener('pointermove',event=>{
      if(!drag||!grip.hasPointerCapture(event.pointerId))return;
      const current=drag.rotated?event.clientX:-event.clientY;
      resize(drag.height+100*(current-drag.start)/stage.clientHeight);
    });
    grip.addEventListener('lostpointercapture',()=>{drag=null;});
    const toggle=button('原稿','script',()=>{
      panel.hidden=!panel.hidden;
      toggle.setAttribute('aria-expanded',String(!panel.hidden));
      toggle.title=panel.hidden?'原稿を表示':'原稿を隠す';
    },true);
    toggle.classList.add('presentation-script-toggle');
    toggle.title='原稿を表示';toggle.setAttribute('aria-expanded','false');
    return {panel,toggle,showText(text){body.textContent=text||'このスライドには原稿がありません。';body.scrollTop=0;}};
  }

  async function mount(figure,url){
    url=new URL(url,document.baseURI).href;
    if(new URL(url).origin!==location.origin)throw Error('スライド資料は同じサイトの資料を指定してください。');
    const rootURL=url,token=Symbol();loading.set(figure,token);
    const rootData=await request(rootURL),variants=[{id:'original',label:'元の資料',src:null}];
    if(rootData.variants!==undefined){
      if(!Array.isArray(rootData.variants)||rootData.variants.length>8)throw Error('比較資料の形式が不正です。');
      for(const variant of rootData.variants){if(!variant||typeof variant.id!=='string'||!/^[-a-z0-9]+$/.test(variant.id)||variants.some(v=>v.id===variant.id)||typeof variant.label!=='string'||!variant.label.trim()||variant.label.length>80)throw Error('比較資料の形式が不正です。');safeAsset(variant.src,rootURL);variants.push(variant);}
    }
    const variantKey='presentation-variant:'+rootURL;let storedVariant;try{storedVariant=localStorage.getItem(variantKey);}catch{}
    const selected=variants.find(v=>v.id===(figure.dataset.presentationVariant||storedVariant||rootData.default_variant))||variants[0];
    if(selected.src)url=safeAsset(selected.src,rootURL);
    const data=selected.src?await request(url):rootData;
    if(loading.get(figure)!==token)return;
    if(data.version!==1||!Array.isArray(data.slides)||data.slides.length<1||data.slides.length>60||data.slides.some(s=>typeof s.title!=='string'||typeof s.script!=='string'))throw Error('スライド資料の形式が不正です。');
    const key='presentation:'+rootURL;let saved={};try{saved=JSON.parse(localStorage.getItem(key)||'{}');}catch{}
    const initialIndex=Number.isInteger(saved.index)?Math.min(Math.max(saved.index,0),data.slides.length-1):0;
    const signature=JSON.stringify([url,data.mode,data.video,data.audio_source,data.slides,variants,selected.id]);if(mounted.get(figure)===signature)return;
    const originalDeckURL=new URL(safeAsset(data.deck,url));
    const deckURL=staticReader||data.generation_options?.visual_mode==='full-image'?await imageDeckURL(originalDeckURL):originalDeckURL;
    const releaseDeck=()=>{if(deckURL.protocol==='blob:')URL.revokeObjectURL(deckURL.href.split('#')[0]);};
    if(loading.get(figure)!==token){releaseDeck();return;}
    listeners.get(figure)?.abort();const controller=new AbortController();listeners.set(figure,controller);
    controller.signal.addEventListener('abort',releaseDeck,{once:true});
    const listen=(target,type,handler)=>target.addEventListener(type,handler,{signal:controller.signal});
    mounted.set(figure,signature);figure.querySelector('video')?.pause();figure.replaceChildren();figure.dataset.component='presentation';figure.classList.add('report-presentation');
    const fallback=figure.nextElementSibling;if(fallback?.matches('[data-presentation-script-fallback],[data-component=details]'))fallback.hidden=true;
    const heading=el('header','presentation-heading');heading.append(icon('slides'),el('strong','','スライド資料'),el('span','presentation-meta',`${data.slides.length}枚${data.duration_seconds?' · '+time(data.duration_seconds):' · 原稿付き'}`));figure.append(heading);
    if(variants.length>1){const choices=el('label','presentation-variants','資料を比較');const select=el('select');select.setAttribute('aria-label','スライド資料の種類');for(const variant of variants){const option=el('option','',variant.label);option.value=variant.id;select.append(option);}select.value=selected.id;select.onchange=()=>{figure.dataset.presentationVariant=select.value;try{localStorage.setItem(variantKey,select.value);}catch{}void mount(figure,rootURL).catch(error=>figure.append(el('p','presentation-error',error.message)));};choices.append(select);figure.append(choices);}
    const frame=el('iframe','presentation-deck');frame.title=data.title;frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';deckURL.hash=String(initialIndex);frame.src=deckURL.href;
    const stage=el('div','presentation-stage');stage.append(frame);figure.append(stage);
    let video=null;
    if(data.mode==='audio'&&data.video){video=el('video','presentation-video');video.controls=true;video.playsInline=true;video.preload='metadata';video.src=safeAsset(data.video,url);if(data.captions){const track=el('track');track.kind='captions';track.srclang='ja';track.label='日本語原稿';track.src=safeAsset(data.captions,url);video.append(track);}stage.append(video);frame.hidden=true;}
    const toolbar=el('div','presentation-toolbar');const position=el('span','presentation-position');position.setAttribute('role','status');
    const current=el('section','presentation-current');current.setAttribute('aria-label','現在のスライドの原稿');const title=el('h3'),script=el('p');current.append(title,script);
    const transcript=el('details','presentation-disclosure presentation-script');
    const all=el('details','presentation-disclosure presentation-all-script');all.append(el('summary','','原稿一覧'));const list=el('ol');all.append(list);
    transcript.append(el('summary','','原稿'),current,all);
    let index=0, narration=null, landscape=null;
    function openLandscape(event){
      if(landscape)return;
      const opener=event.currentTarget;
      let host=document;
      try{host=window.top.document;}catch{/* A cross-origin embed uses its own viewport. */}
      css(host);
      const dialog=el('dialog','presentation-landscape');
      dialog.setAttribute('aria-label',data.title);
      const view=el('div','presentation-landscape-view'), screen=el('div','presentation-landscape-screen');
      // Keep both playback and the inline deck mounted in their original document.
      const enlarged=frame.cloneNode(false);
      enlarged.className='';enlarged.hidden=false;enlarged.inert=true;
      const source=new URL(frame.src);source.hash=String(index);enlarged.src=source.href;
      const bar=el('div','presentation-landscape-bar'),page=el('span','presentation-position');
      page.setAttribute('role','status');
      const back=button('前のスライド','prev',()=>paint(index-1,true));
      const forward=button('次のスライド','next',()=>paint(index+1,true));
      const close=button('横画面表示を閉じる','close',()=>dialog.close());
      const slideStage=el('div','presentation-landscape-stage');
      slideStage.append(enlarged);
      const notes=landscapeScript(slideStage,view);
      notes.showText(data.slides[index].script);
      let displayed=index;
      function sync(){
        page.textContent=position.textContent;
        back.disabled=previous.disabled;forward.disabled=next.disabled;
        enlarged.style.colorScheme=theme();
        if(displayed!==index&&enlarged.contentWindow){
          notes.showText(data.slides[index].script);
          displayed=index;source.hash=String(index);
          enlarged.contentWindow.location.replace(source.href);
        }
      }
      function destroy(){
        landscape=null;dialog.remove();
        if(opener.isConnected&&opener.getClientRects().length){
          const box=opener.getBoundingClientRect();
          if(box.bottom<=0||box.top>=innerHeight)opener.scrollIntoView({block:'nearest',behavior:'instant'});
          opener.focus({preventScroll:true});
        }
      }
      landscape={sync,close:()=>dialog.close()};
      enlarged.addEventListener('load',sync);
      dialog.addEventListener('close',destroy,{once:true});
      screen.addEventListener('click',e=>{
        if(notes.panel.hidden&&!bar.contains(e.target))bar.hidden=!bar.hidden;
      });
      dialog.addEventListener('keydown',e=>{
        if(e.key==='Tab')bar.hidden=false;
        if(e.target.matches('input[type=range]'))return;
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();paint(index+(e.key==='ArrowLeft'?-1:1),true);}
      });
      bar.append(back,page,forward,notes.toggle,close);screen.append(slideStage,bar);view.append(screen);
      const queue=host.defaultView.ExplainerAudioQueue;
      const media=[video,queue?.player,...document.querySelectorAll('audio')].find(m=>m&&!m.paused&&!m.ended);
      if(media)landscapeAudio(screen,view,dialog,media,queue);
      dialog.append(view);host.body.append(dialog);dialog.showModal();sync();close.focus({preventScroll:true});
    }
    controller.signal.addEventListener('abort',()=>landscape?.close(),{once:true});
    function cueAt(seconds){
      const i=data.slides.findIndex(s=>seconds>=s.start&&seconds<s.end);
      if(i<0||i===index)return false;
      paint(i);return true;
    }
    function persist(){try{localStorage.setItem(key,JSON.stringify({index,time:video&&video.readyState>=1?video.currentTime:data.slides[index].start??saved.time??0}));}catch{}}
    const theme=()=>document.documentElement.dataset.theme||(matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
    function paint(i,seek=false){
      if(!Number.isInteger(i)||i<0||i>=data.slides.length)return;index=i;const slide=data.slides[i];
      title.textContent=`${i+1}. ${slide.title}`;script.textContent=slide.script;position.textContent=`${i+1} / ${data.slides.length}`;
      previous.disabled=i===0;next.disabled=i===data.slides.length-1;
      [...list.children].forEach((item,n)=>{item.classList.toggle('is-current',n===i);item.querySelector('button').setAttribute('aria-current',n===i?'step':'false');});
      frame.contentWindow?.postMessage({type:'presentation-slide',index:i,theme:theme()},'*');
      landscape?.sync();
      if(seek&&Number.isFinite(slide.start)){narration?.jump(slide.start);if(video)video.currentTime=slide.start;}
      persist();
    }
    const previous=button('前のスライド','prev',()=>paint(index-1,true)),next=button('次のスライド','next',()=>paint(index+1,true));toolbar.append(previous,position,next);
    let showSlides;
    const setFloatingNarration=(video||data.audio_source?.kind==='existing')&&floatingVideo(stage,video,listen,controller.signal,openLandscape);
    if(video){
      function setView(showVideo){
        frame.hidden=showVideo;video.hidden=!showVideo;
        const label=showVideo?'スライドに切り替え':'動画に切り替え';
        toggle.title=label;toggle.setAttribute('aria-label',label);
        toggle.replaceChildren(icon(showVideo?'slides':'videoView'));
        paint(index);
      }
      showSlides=()=>setView(false);
      const toggle=button('スライドに切り替え','slides',()=>{
        const toVideo=video.hidden;
        setView(toVideo);
        if(toVideo&&narration?.followsAudio())void video.play().catch(showSlides);
      });
      toolbar.append(toggle);
      for(const event of ['timeupdate','seeked'])listen(video,event,()=>{
        if(!narration?.followsAudio())cueAt(video.currentTime);
        persist();
      });
      listen(video,'loadedmetadata',()=>{const slide=data.slides[index],position=Number.isFinite(saved.time)&&saved.time>=(slide.start??0)&&saved.time<(slide.end??video.duration)?saved.time:slide.start??0;if(position>0&&position<video.duration)video.currentTime=position;});
    }
    const expandSlides=button('スライドを横画面で拡大','fullscreen',openLandscape);
    expandSlides.classList.add('presentation-expand-slides');toolbar.append(expandSlides);
    const downloads=el('div','presentation-downloads');downloads.setAttribute('aria-label','資料を開く');
    for(const [file,label,short] of [[data.deck,'スライドを開く','HTML'],[data.script,'原稿を開く','原稿'],[data.video,'動画をダウンロード','MP4']]){if(!file)continue;const link=el('a','presentation-button');link.href=safeAsset(file,url);link.title=label;link.setAttribute('aria-label',label);link.target='_blank';link.rel='noopener';link.append(icon('download'),el('span','',short));downloads.append(link);}
    figure.append(toolbar,transcript,downloads);
    data.slides.forEach((slide,i)=>{const item=el('li');const jump=button(`${i+1}. ${slide.title}${Number.isFinite(slide.start)?' · '+time(slide.start):''}`,'slides',()=>paint(i,true),true);item.append(jump,el('p','',slide.script));list.append(item);});
    listen(frame,'load',()=>paint(index));listen(window,'explainer-theme-change',()=>paint(index));
    listen(window,'message',event=>{if(!frame.hidden&&!narration?.followsAudio()&&event.source===frame.contentWindow&&event.data?.type==='presentation-position'&&Number.isInteger(event.data.index)&&event.data.index!==index)paint(event.data.index);});
    paint(initialIndex);
    narration=followNarration(data,video,cueAt,active=>{
      if(active)showSlides?.();
      setFloatingNarration(active);
    },listen,controller.signal);
    if(video)listen(video,'play',()=>{for(const other of document.querySelectorAll('video,audio'))if(other!==video)other.pause();});
    listen(window,'pagehide',event=>{if(!event.persisted)controller.abort();});
    if(!staticReader&&data.usage){
      const costDisclosure=el('details','presentation-disclosure presentation-cost');
      const costs=el('details','presentation-disclosure presentation-usage');
      costs.append(el('summary','','工程別の内訳・利用量'));
      costDisclosure.append(el('summary','','生成コスト'),costs);
      figure.append(costDisclosure);
      try{const usageURL=safeAsset(data.usage,url),usage=await request(usageURL);const records=el('div','presentation-usage-records');
      const values=usageValues;let shared=[];
      if(selected.src&&rootData.usage){const sharedURL=safeAsset(rootData.usage,rootURL);if(sharedURL!==usageURL){try{shared=(await request(sharedURL)).stages||[];}catch{shared=[{stage:'元資料と共通の工程',cost_usd:null,note:'共通の利用記録を読み込めませんでした。合計には未取得分があります。'}];}}}
      function usageRecord(row){const record=el('section');record.append(el('strong','',row.stage||'生成'));const metadata=[row.model,row.tier,row.duration_seconds?time(row.duration_seconds):null].filter(Boolean).join(' · ');record.append(el('p','',metadata));
        const raw=row.usage||{},{input:tokens,output,cached,cost:amount}=values(row);
        if(tokens!==undefined||output!==undefined)record.append(el('p','',`入力 ${tokens??'不明'} / 出力 ${output??'不明'} / キャッシュ ${cached??'不明'}`));
        if(typeof raw.tokens==='string')record.append(el('p','',raw.tokens));
        const kind=row.cost_kind==='reported'?'提供元の報告値':row.cost_kind==='subscription-allowance-estimate'?'契約枠消費の概算':row.cost_kind==='no-new-api-call'?'今回のAPI呼出しなし':'API料金換算の概算';
        const price=el('p','',finiteCost(amount)?kind+'：':'費用：未取得・不明');
        if(finiteCost(amount))price.append(costAmount(amount));
        record.append(price);if(row.note)record.append(el('p','',row.note));return record;}
      const rows=[...shared,...usage.stages||[]],isAudio=row=>/^音声\s+\d+$/.test(row.stage||''),audioRows=rows.filter(isAudio);
      costs.before(renderCostSummary(rows,shared.length>0));
      let imageGroup=imageCosts(rows.filter(isSlideImage),usageRecord);
      let audioRecord=null;
      if(audioRows.length){
        const sum=key=>{const amounts=audioRows.map(row=>values(row)[key]);return amounts.every(value=>typeof value==='number'&&Number.isFinite(value))?amounts.reduce((total,value)=>total+value,0):undefined;};
        audioRecord=usageRecord({stage:'音声（合計）',model:[...new Set(audioRows.map(row=>row.model).filter(Boolean))].join(' / '),tier:[...new Set(audioRows.map(row=>row.tier).filter(Boolean))].join(' / '),duration_seconds:sum('duration'),input_tokens:sum('input'),output_tokens:sum('output'),cached_tokens:sum('cached'),cost_usd:sum('cost'),cost_kind:audioRows.every(row=>row.cost_kind==='reported')?'reported':'estimated'});
        audioRecord.className='presentation-audio-total';
        const breakdown=el('details','presentation-audio-breakdown');breakdown.append(el('summary','',`スライド別の内訳（${audioRows.length}件）`));
        const clips=el('div','presentation-usage-records');audioRows.forEach(row=>clips.append(usageRecord(row)));breakdown.append(clips);audioRecord.append(breakdown);
      }
      for(const row of rows){if(isSlideImage(row)){if(imageGroup){records.append(imageGroup);imageGroup=null;}}else if(isAudio(row)){if(audioRecord){records.append(audioRecord);audioRecord=null;}}else records.append(usageRecord(row));}
      costs.append(records,el('p','presentation-note',usage.note||'未取得の利用量・費用は不明です。'));const details=el('details');details.append(el('summary','','詳細記録'));const pre=el('pre');pre.textContent=JSON.stringify(usage,null,2);details.append(pre);const link=el('a','','利用記録JSONを開く');link.href=usageURL;link.target='_blank';link.rel='noopener';costs.append(details,link);
    }catch(error){costs.before(renderCostSummary([{stage:'利用記録',cost_usd:null}],false));costs.append(el('p','',error.message));}}

  }
  function enhance(){for(const figure of document.querySelectorAll('[data-presentation-src]'))void mount(figure,figure.dataset.presentationSrc).catch(error=>figure.append(el('p','presentation-error',error.message)));}
  addEventListener('explainer-presentations-refresh',enhance);enhance();
  if(staticReader||(!config.id&&!config.slug))return;
  const managementURL=new URL('presentation-management.js',document.currentScript.src);
  managementURL.search=new URL(document.currentScript.src).search;
  import(managementURL.href).then(({installPresentationManagement})=>{
    installPresentationManagement({config,base,icon,el,button,css,request,time,mount});
  });
})();
