import { AUDIO } from './config.js';

// 事件音效与轻柔配乐共用主音量；配乐只提前调度少量音符。
export class Audio {
  constructor(storage){
    this.storage=storage;this.context=null;this.voices=new Set();this.musicVoices=new Set();this.lastShot=-Infinity;this.musicActive=false;this.music=null;this.musicTimer=null;this.unlockTask=null;this.lastVolume=-1;
    const score=AUDIO.music,beat=60/score.tempo;this.musicDuration=score.melody.length*score.beatsPerBar*beat;this.score=[];
    score.melody.forEach((bar,index)=>{
      const chord=score.chords[index%score.chords.length],start=index*score.beatsPerBar;
      bar.forEach((note,offset)=>{if(note!==null)this.score.push({beat:start+offset,note,gain:score.melodyGain,type:'sine',duration:beat*1.4,attack:score.noteAttackSeconds});});
      score.arpeggio.forEach((part,offset)=>this.score.push({beat:start+offset*score.beatsPerBar/score.arpeggio.length,note:chord[part]+12,gain:score.arpeggioGain,type:'sine',duration:beat*.95,attack:score.noteAttackSeconds}));
      for(const note of chord.slice(0,2))this.score.push({beat:start,note,gain:score.padGain,type:'triangle',duration:beat*score.beatsPerBar*.95,attack:score.padAttackSeconds});
    });
    this.score.sort((a,b)=>a.beat-b.beat);
  }
  async unlock(){
    if(this.unlockTask)return this.unlockTask;
    try{
      if(!this.context){
        const context=new AudioContext();this.context=context;this.master=context.createGain();this.master.gain.value=this.storage.settings.volume;this.lastVolume=this.storage.settings.volume;this.master.connect(context.destination);
        this.musicGain=context.createGain();this.musicGain.gain.value=0;this.musicGain.connect(this.master);
        this.noise=context.createBuffer(1,context.sampleRate,context.sampleRate);const data=this.noise.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
      }
      const context=this.context;
      this.unlockTask=(async()=>{if(context.state==='suspended')await context.resume();this.sync(this.musicActive);})().catch(error=>console.warn('Audio unavailable',error)).finally(()=>{this.unlockTask=null;});
      await this.unlockTask;
    }catch(error){console.warn('Audio unavailable',error);}
  }
  sync(active){
    this.musicActive=active;this.syncVolume();
    if(!active||this.storage.settings.volume<=0||this.context?.state!=='running'){this.stopMusic();return;}
    if(!this.music){this.beginMusic(this.context.currentTime+AUDIO.music.leadSeconds);this.scheduleMusic();}
  }
  syncVolume(){
    if(!this.context||this.lastVolume===this.storage.settings.volume)return;
    const now=this.context.currentTime,volume=this.storage.settings.volume;this.lastVolume=volume;
    this.master.gain.cancelScheduledValues(now);this.master.gain.setValueAtTime(this.master.gain.value,now);
    if(volume<=0){this.master.gain.setValueAtTime(0,now);this.stopMusic();}else this.master.gain.linearRampToValueAtTime(volume,now+.03);
  }
  stopMusic(){
    if(!this.music&&this.musicTimer===null&&!this.musicVoices.size)return;
    if(this.musicTimer!==null)clearTimeout(this.musicTimer);this.musicTimer=null;this.music=null;
    if(this.musicGain){const now=this.context.currentTime;this.musicGain.gain.cancelScheduledValues(now);this.musicGain.gain.setValueAtTime(0,now);}
    for(const voice of this.musicVoices){try{voice.stop();}catch{}}this.musicVoices.clear();
  }
  stop(){
    this.musicActive=false;this.stopMusic();for(const voice of this.voices){try{voice.stop();}catch{}}this.voices.clear();
  }
  track(source,nodes,music=false){
    this.voices.add(source);if(music)this.musicVoices.add(source);
    source.onended=()=>{this.voices.delete(source);this.musicVoices.delete(source);source.disconnect();for(const node of nodes)node.disconnect();};
  }
  tone(frequency,duration,type,level,at=this.context.currentTime,{to=frequency,attack=.008,music=false}={}){
    const context=this.context,oscillator=context.createOscillator(),gain=context.createGain();oscillator.type=type;oscillator.frequency.setValueAtTime(frequency,at);
    if(to!==frequency)oscillator.frequency.exponentialRampToValueAtTime(to,at+duration);
    gain.gain.setValueAtTime(.0001,at);gain.gain.linearRampToValueAtTime(level,at+Math.min(attack,duration*.25));gain.gain.exponentialRampToValueAtTime(.0001,at+duration);
    oscillator.connect(gain).connect(music?this.musicGain:this.master);this.track(oscillator,[gain],music);oscillator.start(at);oscillator.stop(at+duration+.02);
  }
  noiseSweep(settings,type){
    const context=this.context,source=context.createBufferSource(),filter=context.createBiquadFilter(),gain=context.createGain(),now=context.currentTime;
    source.buffer=this.noise;source.loop=true;filter.type=type;filter.frequency.setValueAtTime(settings.noiseFrom,now);filter.frequency.exponentialRampToValueAtTime(settings.noiseTo,now+settings.duration);filter.Q.value=.5;
    gain.gain.setValueAtTime(.0001,now);gain.gain.linearRampToValueAtTime(settings.noiseGain,now+.025);gain.gain.exponentialRampToValueAtTime(.0001,now+settings.duration);
    source.connect(filter).connect(gain).connect(this.master);this.track(source,[filter,gain]);source.start(now);source.stop(now+settings.duration+.02);
  }
  play(kind){
    const context=this.context;if(!context||context.state!=='running'||this.storage.settings.volume<=0)return;this.syncVolume();
    if(kind==='shot'){if(context.currentTime-this.lastShot<1/AUDIO.maxShotsPerSecond)return;this.lastShot=context.currentTime;}
    if(kind==='supernova'){
      const effect=AUDIO.supernova;this.noiseSweep(effect,'lowpass');this.tone(effect.bassFrom,effect.duration,'sine',effect.bassGain,context.currentTime,{to:effect.bassTo});
      effect.sparkles.forEach((frequency,index)=>this.tone(frequency,effect.sparkleDuration,'sine',effect.sparkleGain,context.currentTime+(index+1)*effect.sparkleDelay));return;
    }
    if(kind==='formation'){
      const effect=AUDIO.formation;this.noiseSweep(effect,'bandpass');effect.notes.forEach((frequency,index)=>this.tone(frequency,effect.noteDuration,'triangle',effect.noteGain,context.currentTime+index*effect.noteDelay,{to:frequency*1.25,attack:.06}));return;
    }
    const notes={shot:[650,.045,'sine'],letter:[880,.1,'sine'],undo:[260,.14,'triangle'],success:[1046,.28,'sine'],wrong:[110,.28,'sawtooth'],shell:[170,.18,'triangle'],kill:[65,.25,'sawtooth'],hurt:[160,.22,'square'],won:[784,.65,'sine'],lost:[130,.6,'triangle'],tick:[540,.05,'sine']}[kind];if(!notes)return;
    const [frequency,duration,type]=notes;this.tone(frequency,duration,type,kind==='shot'?.06:.13,context.currentTime,{to:kind==='success'||kind==='won'?frequency*1.5:frequency*.55});
  }
  beginMusic(start){
    const score=AUDIO.music,end=start+this.musicDuration,gain=this.musicGain.gain,level=score.volume*score.relativeVolume;this.music={start,end,cursor:0};
    gain.cancelScheduledValues(this.context.currentTime);gain.setValueAtTime(0,start);gain.linearRampToValueAtTime(level,start+score.fadeInSeconds);gain.setValueAtTime(level,end-score.fadeOutSeconds);gain.linearRampToValueAtTime(0,end);
  }
  scheduleMusic(){
    this.musicTimer=null;if(!this.musicActive||!this.music||this.storage.settings.volume<=0||this.context.state!=='running'){this.stopMusic();return;}
    const now=this.context.currentTime,score=AUDIO.music;
    if(now+score.lookAheadSeconds>=this.music.end+score.restSeconds)this.beginMusic(Math.max(this.music.end+score.restSeconds,now+score.leadSeconds));
    const music=this.music,beat=60/score.tempo;
    while(music.cursor<this.score.length){
      const note=this.score[music.cursor],at=music.start+note.beat*beat;if(at>now+score.lookAheadSeconds)break;music.cursor++;
      // 调度卡顿时跳过错过的音符，避免恢复后挤在一起播放。
      if(at<now)continue;
      this.tone(440*2**((note.note-69)/12),Math.min(note.duration,music.end-at),note.type,note.gain,at,{music:true,attack:note.attack});
    }
    this.musicTimer=setTimeout(()=>this.scheduleMusic(),score.schedulerMilliseconds);
  }
}
