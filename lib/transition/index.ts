// Everything that exists only because of System Transition (the agency's own company that moved here from
// the old Transition Attendance system) lives in this folder: legacy sign-in, hiding requests withdrawn in
// the old system, the sales figures pull, and the branch review RPC name. The rest of Hodoory imports from
// here and never calls the transition-* edge functions directly (tests/transition-isolation.test.mjs).
// When Transition's staff have fully moved, this folder and the transition-* functions can be retired.
export{signInWithTransition}from'./auth';
export{displayRequest}from'./display';
export{syncTransitionSales}from'./sales';
/** Branch managers of System Transition review requests through this RPC instead of hodoory_approvals. */
export const TRANSITION_REVIEW_RPC='hodoory_transition_review';
