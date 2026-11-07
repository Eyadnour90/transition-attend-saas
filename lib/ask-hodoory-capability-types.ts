export type CohortMetric='lateEvents'|'lateMinutes'|'absenceDays'|'unpermittedLateEvents'|'loanDue'|'unpaid';
export type CohortCondition={metric:CohortMetric;op:'gt'|'gte'|'lt'|'lte'|'eq';value:number};
export type CohortExpression={operator:'and'|'or';conditions:CohortCondition[]};
export type AskCapability={mode:'policy';topic:'all'|'late'|'leave'|'permissions'|'overtime'}|{mode:'payslip'}|{mode:'cohort';expression:CohortExpression;financial:boolean}|{mode:'review'};
