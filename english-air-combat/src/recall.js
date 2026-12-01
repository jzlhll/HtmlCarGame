import { LEARNING } from './config.js';

// 按设备本地日历日计间隔，跨夏令时也只推进一个日历日。
export function studyDay(time=Date.now()){
  const date=new Date(time);
  return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000;
}

export function nextMemory(previous,answer,practised,time){
  const intervals=LEARNING.reviewDays;
  if(answer){
    const day=studyDay(answer.time);
    if(!previous||day>=previous.due){
      const stage=answer.correct?Math.min((previous?.stage??0)+1,intervals.length-1):0;
      return {stage,due:day+intervals[stage],day,correct:answer.correct,method:answer.method};
    }
  }
  if(previous||!practised)return previous;
  const day=studyDay(time);
  return {stage:0,due:day+intervals[0],day};
}
export function sessionMemory(previous,result,id){
  const practised=result.records.some(record=>record.wordId===id&&record.kind!=='incomplete');
  return nextMemory(previous,result.recall?.[id],practised,result.time);
}

export function recallPieces(word){
  const size=word.length>7?3:word.length>3?2:1;
  const pieces=word.match(new RegExp('.{1,'+size+'}','g'));
  return [...pieces.slice(1),pieces[0]];
}
