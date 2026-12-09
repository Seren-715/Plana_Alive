type Rule={id:string;enabled:boolean;matchType:'uid'|'name';target:string;identity:string;address:string};
type Sender={uid:string;name:string};
export function validateLiveUserRules(rules:Rule[]):Rule[];
export function validateLiveSender(sender:unknown):Sender|undefined;
export function resolveLiveIdentity(sender:unknown,rules?:Rule[]):{identity:string;address:string;matchedBy:'uid'|'name'}|undefined;
export function liveIdentityInstruction(sender:unknown,identity:unknown):string;
