// Roles and what each may do. Shared by the API routes, the MCP server and the interface.
// Signed-out visitors and signed-in people who are not members get `viewer` once sign-in is
// configured; before that, the planner stays open for editing as it always was.

export const roles=["viewer","editor","admin","owner"];
export const roleNames={viewer:"Viewer",editor:"Editor",admin:"Admin",owner:"Owner"};
export const roleInfo={
 viewer:"See the design and play the show",
 editor:"Edit designs and the shared show",
 admin:"Editor, plus manage members",
 owner:"Admin, plus manage admins and owners"
};

const grants={
 "design:read":"viewer",
 "show:read":"viewer",
 "design:write":"editor",
 "show:write":"editor",
 "members:read":"admin",
 "members:write":"admin",
 // Personal access tokens (MCP and API clients) need a signed-in member.
 "tokens:own":"viewer"
};
export const permissions=Object.keys(grants);

export const rank=role=>roles.indexOf(role);
export const isRole=role=>roles.includes(role);
export const atLeast=(role,min)=>rank(role)>=rank(min);
export const lower=(a,b)=>rank(a)<=rank(b)?a:b;

export function can(role,permission){
 const min=grants[permission];
 return !!min&&isRole(role)&&atLeast(role,min);
}
export const allowed=role=>permissions.filter(p=>can(role,p));

/** Role for a request with no member record. */
export const anonymousRole=authEnabled=>authEnabled?"viewer":"editor";

/**
 * Whether `actor` may give `target` (currently `from`, or new when null) the role `to`.
 * Admins manage editors and viewers; only owners touch admins and owners. Nobody demotes
 * or removes the last owner.
 */
export function canAssign(actor,from,to,ownerCount){
 if(!can(actor,"members:write"))return "You can't manage members.";
 const top=actor==="owner";
 if(to!==null&&!isRole(to))return "Unknown role.";
 if(!top&&((from&&atLeast(from,"admin"))||(to&&atLeast(to,"admin"))))return "Only an owner can manage admins and owners.";
 if(from==="owner"&&to!=="owner"&&ownerCount<=1)return "Keep at least one owner.";
 return "";
}

/** The most a new access token can be granted: never more than its creator holds. */
export const tokenRoles=role=>roles.filter(r=>atLeast(role,r));
