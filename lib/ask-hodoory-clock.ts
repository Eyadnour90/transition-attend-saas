import type{Snapshot}from'./types.ts';
import{REVIEW_DAY}from'./review.ts';
import{askLocalDay}from'./ask-hodoory-language.ts';
// Demo questions use the same business day as the workspace, never the visitor's real day.
export function askQuestionNow(s:Snapshot,review:boolean,actualNow:string){
 if(!review)return actualNow;
 const desired=s.attendanceDay||REVIEW_DAY,date=new Date(desired+'T12:00:00Z'),local=askLocalDay(date.toISOString(),s.company.policy.timezone);
 const days=(Date.parse(desired+'T12:00:00Z')-Date.parse(local+'T12:00:00Z'))/86400000;
 date.setUTCDate(date.getUTCDate()+days);return date.toISOString();
}
