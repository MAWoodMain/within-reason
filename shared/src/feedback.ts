export const feedbackDefaults={enabled:true,cpu:15,memory:10,failures:10,repeat:3};
export type FeedbackPolicy=typeof feedbackDefaults;
export type Finding='cpu'|'memory'|'failures'|'recurrence'|'escalation'|'repair'|'gap';
export const findingNames:Record<Finding,string>={
  cpu:'Possible CPU regression',memory:'Possible memory regression',failures:'Possible availability regression',
  recurrence:'Recurring service incident',escalation:'Unacknowledged service incident',
  repair:'Recovery requires investigation',gap:'Notification history incomplete',
};
export type IssueState='open'|'tracking'|'resolved'|'dismissed';
export interface DevelopmentIssue {
  id:number; kind:Finding; title:string; build:string|null; baseline:string|null; evidence:string;
  firstSeen:number; lastSeen:number; occurrences:number; state:IssueState; revision:number;
  incident:number|null; github:number|null; reserved:number|null;
}
export interface Comparison {
  at:number; current:string; previous:string; busy:number; running:number; counts:number[];
  metrics:Record<'cpu'|'memory'|'failures',number[]>;
}
export interface FeedbackView {
  policy:FeedbackPolicy; revision:number; writable:boolean; cursor:number; checked:number;
  comparison:Comparison|null; reason:string; issues:DevelopmentIssue[]; total:number;
}
export interface IssueDetail {
  issue:DevelopmentIssue; draft:{title:string;body:string}; writable:boolean;
  history:{at:number;action:string;actor:string}[];
}
