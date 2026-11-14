import type{Policy}from './types.ts';
const minute=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3));
export const clockTime=(v:number)=>String(Math.floor((v%1440+1440)%1440/60)).padStart(2,'0')+':'+String((v%60+60)%60).padStart(2,'0');
export function flexibleSchedule(p:Pick<Policy,'start'|'end'|'overnight'|'flexMinutes'>,inTime?:string){
 const start=minute(p.start),end=minute(p.end)+(p.overnight?1440:0),flex=p.flexMinutes||0;
 let actual=inTime?minute(inTime):start;if(p.overnight&&actual<start&&actual<=minute(p.end))actual+=1440;
 const offset=Math.min(flex,Math.max(0,actual-start));
 return{latestStart:start+flex,expectedEnd:end+offset,duration:end-start,expectedOutTime:clockTime(end+offset),latestStartTime:clockTime(start+flex)};
}
