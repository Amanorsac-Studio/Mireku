/*──────────────── stem player ────────────────
   When a song has been separated, the four stems — not the imported file —
   become the audio: that is what lets the bass be muted to play along, or one
   instrument be heard alone. A song that has not been separated plays the same
   way as ONE stem, so speed, pitch, the click and the count-in work on every
   imported song.

   THE STRETCHER. Speed and pitch are done by Signalsmith Stretch (MIT, the
   official Web Audio build, vendored into stemplayer.js and served from inside
   the app). All the stems go into ONE stretcher as one multichannel signal
   (two channels per stem), so a single STFT moves every stem by exactly the
   same amount and they cannot drift apart. Its output is split back into
   stems, each through its own gain (mute, solo, level: applied AFTER the
   stretcher, so they act at once), then summed through the Learn volume.

   THE CLOCK. Every change (play, pause, seek, speed, pitch, loop) is a
   segment of the stretcher's own schedule: "from context time OUT, play song
   time IN at RATE". The stretcher compensates its own latency, so the song
   position heard at any context time follows from that schedule exactly. The
   playhead, the analysis display and the click all read it (PT below).

   THE CLICK. Clicks are AudioBufferSources started at the context time where
   a beat of the song will be heard, planned a few hundred milliseconds ahead.
   Same clock as the stretcher, so the click sits on the beat at any speed and
   pitch, and the count-in leads straight into the first beat. */
const STEMS=[{k:'drums',n:'Drums'},{k:'bass',n:'Bass'},{k:'other',n:'Guitar & keys'},{k:'vocals',n:'Vocals'}];

/*<player-timeline>  pure functions, no page state; stemplayer.test.js runs them offline */
const PT={
  /** The segment in force at context time t (segments are in time order). */
  seg(segs,t){ let s=segs[0]; for(const x of segs) if(x.out<=t) s=x; return s; },
  /** The stretcher's loop: past the loop end, it plays from the loop start. */
  wrap(s,u){ return (s.b>s.a&&u>=s.b)?s.a+((u-s.a)%(s.b-s.a)):u; },
  /** The song position heard at context time t. */
  posAt(segs,t){
    const s=PT.seg(segs,t); if(!s) return 0;
    if(!s.active||t<s.out) return s.in;
    return PT.wrap(s,s.in+(t-s.out)*s.rate);
  },
  /** First index i with b[i] >= x. */
  first(b,x){ let lo=0, hi=b.length; while(lo<hi){ const m=(lo+hi)>>1; if(b[m]<x-1e-9) lo=m+1; else hi=m; } return lo; },
  /** Every beat heard between context times t0 and t1: [{t, i}], in order. */
  beatsBetween(segs,beats,t0,t1){
    const out=[];
    for(let k=0;k<segs.length;k++){
      const s=segs[k]; if(!s.active||!(s.rate>0)) continue;
      const lo=Math.max(t0,s.out), hi=Math.min(t1,k+1<segs.length?segs[k+1].out:Infinity);
      if(!(hi>lo)) continue;
      let t=lo, p=PT.wrap(s,s.in+(lo-s.out)*s.rate);
      for(let guard=0;t<hi&&guard<10000;guard++){
        const end=(s.b>s.a&&p<s.b)?s.b:Infinity;            // the next loop jump
        const te=Math.min(hi,t+(end-p)/s.rate), pe=p+(te-t)*s.rate;
        for(let i=PT.first(beats,p);i<beats.length&&beats[i]<pe-1e-9;i++) out.push({t:t+(beats[i]-p)/s.rate,i});
        if(te>=hi) break;
        t=te; p=s.a;
      }
    }
    return out;
  },
  /** The beat length (song seconds) around song time p. */
  gapAt(beats,p,tempo){
    const i=PT.first(beats,p);
    if(beats.length>1){ const j=Math.min(Math.max(i,1),beats.length-1); const g=beats[j]-beats[j-1]; if(g>0.15&&g<2) return g; }
    return tempo>0?60/tempo:0.5;
  },
  /** A count-in of n clicks that leads into the first beat at or after song
   *  time `at`, none of them earlier than context time `earliest`. Returns the
   *  context time the song starts and the click times. */
  countIn(beats,at,rate,n,tempo,earliest){
    const gap=PT.gapAt(beats,at,tempo)/rate, j=PT.first(beats,at);
    const lead=j<beats.length?(beats[j]-at)/rate:0;            // song start to its first beat
    const start=Math.max(earliest,earliest+n*gap-lead), first=start+lead;
    const clicks=[]; for(let k=n;k>=1;k--) clicks.push(first-k*gap);
    return {start,clicks};
  },
  /** Detected beats, each moved onto a straight line through its neighbours.
   *  The tracker pulls every beat to the nearest onset, which leaves it up to
   *  an eighth of a beat early or late; a click on those times wobbles around
   *  a steady band. Each beat goes onto the straight line (beat number against
   *  time) through its neighbours: the window centred on it, or the one just
   *  before or just after it if that fits better, so a change of tempo is not
   *  smeared across it. A beat is never moved more than the tracker could
   *  have moved it (an eighth of a beat). */
  steady(b,W){
    W=W||6; const n=b.length; if(n<5) return b.slice();
    const fitOf=(lo,hi,i)=>{
      lo=Math.max(0,lo); hi=Math.min(n-1,hi); if(hi-lo<3) return null;
      let sx=0, sy=0, sxx=0, sxy=0, m=0;
      for(let j=lo;j<=hi;j++){ sx+=j; sy+=b[j]; sxx+=j*j; sxy+=j*b[j]; m++; }
      const den=m*sxx-sx*sx; if(!den) return null;
      const beta=(m*sxy-sx*sy)/den, alpha=(sy-beta*sx)/m;
      let e=0; for(let j=lo;j<=hi;j++){ const r=b[j]-(alpha+beta*j); e+=r*r; }
      return {t:alpha+beta*i, e:e/m, beat:beta};
    };
    const out=new Array(n);
    for(let i=0;i<n;i++){
      // the centred window, unless one side fits far better (a tempo change)
      let best=fitOf(i-W,i+W,i), side=null;
      for(const f of [fitOf(i-W,i,i),fitOf(i,i+W,i)]) if(f&&(!side||f.e<side.e)) side=f;
      if(side&&(!best||side.e*4<best.e)) best=side;
      out[i]=best&&Math.abs(best.t-b[i])<=0.125*Math.abs(best.beat)?+best.t.toFixed(4):b[i];
    }
    for(let i=1;i<n;i++) if(!(out[i]>out[i-1])) out[i]=b[i];
    return out;
  },
  /** Each beat's place in the bar with n beats to the bar, counting from the
   *  beat at index d (a "1"). */
  barOf(count,d,n){ const a=new Array(count); for(let i=0;i<count;i++) a[i]=(((i-d)%n)+n)%n; return a; }
};
/*</player-timeline>*/

const SP={
  ctx:null, node:null, ready:false, loading:false, lesson:null, mode:'',
  pos:0, dur:0, playing:false,
  mix:STEMS.map(()=>({mute:false,solo:false,level:1})),
  // the stretcher's schedule as the page keeps it, and what the next segment uses
  segs:[{out:-1,in:0,rate:1,active:false,a:0,b:0}], lat:0.16, outLat:0.08,
  rate:1, pitch:0, loopAB:null, startT:0, countN:0, timer:0,
  // the click
  beats:[], accents:[], tempo:0, clickOn:false, clicks:[], cursor:0, lastClick:-1,
  stemGain:[], graph:[],

  gains(){
    if(this.mode==='mix') return [1];
    const anySolo=this.mix.some(m=>m.solo);
    return this.mix.map(m=>(m.mute||(anySolo&&!m.solo))?0:m.level);
  },
  push(){
    if(this.ctx){ const g=this.gains(), now=this.ctx.currentTime;
      this.stemGain.forEach((n,i)=>n.gain.setTargetAtTime(g[i]!=null?g[i]:1,now,0.004)); }
    renderStemTiles();
  },
  /** The Learn volume (0..1): the song only, not the click. */
  setVolume(v){ if(this.songGain) this.songGain.gain.setTargetAtTime(clamp(v,0,1),this.ctx.currentTime,0.012); },

  async attach(){
    if(this.ctx) return;
    const AC=window.AudioContext||window.webkitAudioContext;
    const ctx=new AC();
    // stemplayer.js holds the stretcher: the page needs its node factory, the
    // audio thread its processor. One file, served from inside the app.
    if(typeof SignalsmithStretch!=='function')
      await new Promise((ok,fail)=>{ const s=document.createElement('script'); s.src='stemplayer.js'; s.onload=ok; s.onerror=fail; document.head.appendChild(s); });
    await ctx.audioWorklet.addModule('stemplayer.js');
    this.songGain=ctx.createGain(); this.songGain.gain.value=clamp(L.vol!=null?L.vol:1,0,1); this.songGain.connect(ctx.destination);
    this.clickGain=ctx.createGain(); this.clickGain.connect(ctx.destination);
    const tone=(hz,amp)=>{ const n=Math.round(ctx.sampleRate*0.05), b=ctx.createBuffer(1,n,ctx.sampleRate), d=b.getChannelData(0); let ph=0;
      for(let i=0;i<n;i++){ ph+=2*Math.PI*hz/ctx.sampleRate; d[i]=Math.sin(ph)*Math.exp(-i/(ctx.sampleRate*0.009))*Math.min(1,i/(ctx.sampleRate*0.0005))*amp; } return b; };
    this.clkHi=tone(2000,0.45); this.clkLo=tone(1500,0.45*0.7);
    this.ctx=ctx;
  },

  /** A stretcher for `stems` stereo stems, wired to the stem gains. */
  async engine(stems){
    this.dispose();
    const ctx=this.ctx, ch=2*stems;
    const node=await SignalsmithStretch(ctx,{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[ch]});
    // 160 ms blocks: measurably cleaner than the default 120 ms on held notes
    // and low strings, with no more pre-echo on drums.
    await node.configure({blockMs:160});
    this.lat=await node.latency();
    this.outLat=this.lat/2;        // a block of input and a block of output latency, half each
    const split=ctx.createChannelSplitter(ch); node.connect(split);
    this.graph=[node,split]; this.stemGain=[];
    for(let s=0;s<stems;s++){
      const m=ctx.createChannelMerger(2), g=ctx.createGain();
      split.connect(m,2*s,0); split.connect(m,2*s+1,1); m.connect(g); g.connect(this.songGain);
      this.graph.push(m,g); this.stemGain.push(g);
    }
    this.node=node;
    this.segs=[{out:-1,in:0,rate:this.rate,active:false,a:0,b:0}];
    return node;
  },
  dispose(){
    this.stopTimer(); this.cancelClicks(-Infinity,true);
    if(this.node){ try{ this.node.stop(); this.node.dropBuffers(); }catch(_){} }
    this.graph.forEach(n=>{ try{ n.disconnect(); }catch(_){} });
    this.graph=[]; this.stemGain=[]; this.node=null; this.playing=false;
  },
  /** Hand decoded stereo stems ([[L,R],...]) to a new stretcher. The arrays are
   *  TRANSFERRED, so the page keeps no second copy of the audio. */
  async feed(stems){
    const node=await this.engine(stems.length), chans=[], move=[];
    stems.forEach(s=>{ chans.push(s[0],s[1]); [s[0].buffer,s[1].buffer].forEach(b=>{ if(!move.includes(b)) move.push(b); }); });
    await node.addBuffers(chans,move);
  },

  /** Fetch, decode and hand the four stems to the stretcher. */
  async load(lessonId){
    if(this.lesson===lessonId&&this.ready&&this.mode==='stems') return true;
    this.loading=true; this.ready=false; this.lesson=lessonId; this.mode='stems';
    const gen=this.gen=(this.gen||0)+1, stale=()=>gen!==this.gen;
    try{
      await this.attach();
      const bufs=[];
      for(let i=0;i<STEMS.length;i++){
        if(stale()) return false;              // another song was opened meanwhile
        progress('Loading '+STEMS[i].n.toLowerCase(), i/STEMS.length);
        const r=await fetch('stems/'+lessonId+'/'+STEMS[i].k+'.wav');
        if(!r.ok) throw new Error('missing stem');
        bufs.push(await this.ctx.decodeAudioData(await r.arrayBuffer()));
      }
      if(stale()) return false;
      await this.feed(bufs.map(b=>[b.getChannelData(0),b.numberOfChannels>1?b.getChannelData(1):b.getChannelData(0)]));
      if(stale()) return false;
      this.dur=bufs[0].duration; this.pos=0; this.ready=true;
      this.push();
      this.sync();
      progress(null);
      return true;
    }catch(err){ if(stale()) return false; this.ready=false; this.lesson=null; progress(null); toast('The stems could not be loaded. Separate the song again.'); return false; }
    finally{ if(!stale()) this.loading=false; }
  },

  /** The whole song as ONE stem, for a song that has not been separated. */
  async loadMix(lessonId,blob){
    this.loading=true; this.ready=false; this.lesson=lessonId; this.mode='mix';
    const gen=this.gen=(this.gen||0)+1, stale=()=>gen!==this.gen;
    try{
      await this.attach();
      progress('Loading the song',0.2);
      const ab=await this.ctx.decodeAudioData(await blob.arrayBuffer());
      if(stale()||L.lessonId!==lessonId){ if(!stale()) progress(null); return false; }
      await this.feed([[ab.getChannelData(0), ab.numberOfChannels>1?ab.getChannelData(1):ab.getChannelData(0)]]);
      if(stale()) return false;
      this.dur=ab.duration; this.pos=0; this.ready=true;
      this.push(); this.sync();
      progress(null);
      return true;
    }catch(err){ if(stale()) return false; this.ready=false; this.lesson=null; this.mode=''; progress(null); return false; }
    finally{ if(!stale()) this.loading=false; }
  },

  /** The song's beat, the click and the pitch, after any load or timing edit. */
  sync(){
    const a=grid()||{};
    this.beats=a.beats||[]; this.accents=(a.inBar||[]).map(x=>x===0); this.tempo=a.tempo||0;
    this.clickOn=!!L.click;
    if(this.playing){ const now=this.ctx.currentTime; this.cancelClicks(now); this.cursor=now; }
    if((L.pitch||0)!==this.pitch) this.setPitch(L.pitch||0);
  },
  setPitch(st){ this.pitch=st; this.change(); },
  setClick(on){
    this.clickOn=!!on;
    if(!this.ctx) return;
    const now=this.ctx.currentTime;
    if(!on) this.cancelClicks(now); else this.cursor=Math.min(this.cursor,now);
  },
  unload(){
    this.gen=(this.gen||0)+1;
    this.dispose();
    this.mode='';
    this.ready=false; this.playing=false; this.lesson=null; this.pos=0; this.dur=0;
  },

  //---------------------------------------------------------------- the clock
  /** Add a segment to the stretcher's schedule (and to the page's copy). As
   *  the stretcher does, a new segment replaces any not yet reached. */
  schedule(out,input,active){
    const now=this.ctx.currentTime, lp=this.loopAB;
    const seg={out,in:input,rate:this.rate,active,a:lp?lp.a:0,b:lp?lp.b:0};
    this.segs=this.segs.filter((s,i)=>i===0||s.out<now);
    let keep=0; this.segs.forEach((s,i)=>{ if(s.out<=now) keep=i; }); this.segs=this.segs.slice(keep);
    this.segs.push(seg);
    this.node.schedule({output:out,active,input,rate:this.rate,semitones:this.pitch,loopStart:seg.a,loopEnd:seg.b});
    this.cancelClicks(out); this.cursor=Math.min(this.cursor,out);
  },
  /** The context time whose audio is reaching the speakers now. */
  heard(){
    const c=this.ctx;
    try{ const ts=c.getOutputTimestamp(); if(ts&&ts.contextTime>0) return ts.contextTime+Math.max(0,(performance.now()-ts.performanceTime)/1000); }catch(_){}
    return c.currentTime-(c.outputLatency||c.baseLatency||0);
  },
  /** Speed, pitch, a seek or the loop changed: carry on from where the song
   *  will be when the stretcher can take the change in. */
  change(seekTo){
    if(!this.ready||!this.node||!this.playing) return;
    const now=this.ctx.currentTime;
    if(now<this.startT){                         // still counting in: start again
      const at=seekTo!=null?seekTo:this.segs[this.segs.length-1].in;
      this.halt(); this.play(at,this.countN); return;
    }
    const t=now+this.lat;
    this.schedule(t,seekTo!=null?seekTo:PT.posAt(this.segs,t),true);
  },
  halt(){
    const tc=this.ctx.currentTime+this.outLat, p=this.ctx.currentTime<this.startT?this.segs[this.segs.length-1].in:PT.posAt(this.segs,tc);
    this.schedule(tc,clamp(p,0,this.dur),false);
    this.pos=clamp(p,0,this.dur); this.playing=false; this.stopTimer();
  },

  //---------------------------------------------------------------- the click
  clickAt(t,accent,countIn){
    const s=this.ctx.createBufferSource(); s.buffer=accent?this.clkHi:this.clkLo; s.connect(this.clickGain);
    s.start(Math.max(t,this.ctx.currentTime));
    const c={t,s,countIn:!!countIn}; this.clicks.push(c);
    s.onended=()=>{ const i=this.clicks.indexOf(c); if(i>=0) this.clicks.splice(i,1); };
  },
  /** Silence every planned click from context time t on (the count-in's too, if asked). */
  cancelClicks(t,countIn){
    this.clicks=this.clicks.filter(c=>{
      if(c.t<t-1e-4||(c.countIn&&!countIn)) return true;
      try{ c.s.stop(); }catch(_){}
      return false;
    });
  },
  tick(){
    if(!this.playing||!this.ctx) return;
    const now=this.ctx.currentTime;
    this.pos=clamp(PT.posAt(this.segs,this.heard()),0,this.dur);
    if(!this.loopAB&&now>=this.startT&&PT.posAt(this.segs,now)>=this.dur){
      this.schedule(now,this.dur,false); this.pos=this.dur; this.playing=false; this.stopTimer(); return;
    }
    const until=now+0.3;                          // plan 300 ms ahead
    if(this.clickOn&&until>this.cursor){
      for(const b of PT.beatsBetween(this.segs,this.beats,Math.max(this.cursor,now),until)){
        if(Math.abs(b.t-this.lastClick)<0.002) continue;
        this.clickAt(b.t,this.accents.length?!!this.accents[b.i]:false); this.lastClick=b.t;
      }
    }
    this.cursor=Math.max(this.cursor,until);
  },
  startTimer(){ this.stopTimer(); this.timer=setInterval(()=>this.tick(),25); this.tick(); },
  stopTimer(){ if(this.timer) clearInterval(this.timer); this.timer=0; },

  //---------------------------------------------------------------- transport
  play(at,countIn){
    if(!this.ready||!this.node) return;
    this.ctx.resume();
    at=clamp(at==null?this.pos:at,0,this.dur);
    const now=this.ctx.currentTime, earliest=now+this.lat+0.03;
    const ci=countIn>0?PT.countIn(this.beats,at,this.rate,countIn,this.tempo,earliest):{start:earliest,clicks:[]};
    this.countN=countIn||0; this.startT=ci.start; this.cursor=now; this.lastClick=-1;
    this.schedule(ci.start,at,true);
    ci.clicks.forEach((t,k)=>this.clickAt(t,k===0,true));
    this.pos=at; this.playing=true; this.startTimer();
  },
  pause(){ if(!this.ready||!this.node) return; if(this.playing) this.halt(); this.cancelClicks(this.ctx.currentTime,true); this.playing=false; },
  seekTo(t){ if(!this.ready) return; this.pos=clamp(t,0,this.dur); if(this.playing) this.change(this.pos); },
  setRate(r){ this.rate=r; this.change(); },
  setLoop(a,b,on){ this.loopAB=on&&b>a?{a:a||0,b:b||0}:null; this.change(); }
};
