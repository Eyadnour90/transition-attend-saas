// Employee files are detail pages, so they must be reachable without adding
// another sidebar destination. Initial policy setup and support scopes still win.
export function workspacePages(visible:string[],setupRequired:boolean,supportOnly:boolean){return setupRequired?['settings','support']:[...visible,'support',...(supportOnly?[]:['employee-file'])]}
