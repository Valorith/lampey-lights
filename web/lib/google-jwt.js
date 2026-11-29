// Verify a Google Identity Services ID token (an RS256 JWT) without a client secret.
// Keys come from Google's published JWKS; `getKeys` is injectable for tests.

const issuers=new Set(["accounts.google.com","https://accounts.google.com"]);
export const googleCerts="https://www.googleapis.com/oauth2/v3/certs";

const b64url=s=>{const p=s.replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(p+"=".repeat((4-p.length%4)%4)),c=>c.charCodeAt(0))};
const json=s=>JSON.parse(new TextDecoder().decode(b64url(s)));

let cache={keys:null,until:0};
export async function googleKeys(fetcher=fetch){
 if(cache.keys&&Date.now()<cache.until)return cache.keys;
 const res=await fetcher(googleCerts);
 if(!res.ok)throw new Error("Could not reach Google to check sign-in");
 const age=Number(/max-age=(\d+)/.exec(res.headers.get("cache-control")||"")?.[1]||3600);
 cache={keys:(await res.json()).keys,until:Date.now()+Math.min(age,86400)*1000};
 return cache.keys;
}

/**
 * Returns {sub, email, name, picture} for a valid token issued to `clientId`, or throws.
 * Requires a verified email.
 */
export async function verifyGoogleIdToken(token,clientId,{getKeys=googleKeys,now=Date.now()}={}){
 if(!clientId)throw new Error("Google sign-in is not configured");
 const parts=String(token||"").split(".");
 if(parts.length!==3)throw new Error("Malformed sign-in token");
 const header=json(parts[0]),claims=json(parts[1]);
 if(header.alg!=="RS256")throw new Error("Unexpected token algorithm");
 const jwk=(await getKeys()).find(k=>k.kid===header.kid);
 if(!jwk)throw new Error("Unknown signing key");
 const key=await crypto.subtle.importKey("jwk",{kty:jwk.kty,n:jwk.n,e:jwk.e,alg:"RS256",ext:true},{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
 const ok=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,b64url(parts[2]),new TextEncoder().encode(parts[0]+"."+parts[1]));
 if(!ok)throw new Error("Invalid sign-in token signature");
 const secs=now/1000,skew=60;
 if(!issuers.has(claims.iss))throw new Error("Token was not issued by Google");
 if(claims.aud!==clientId)throw new Error("Token was issued for another app");
 if(!(claims.exp>secs-skew))throw new Error("Sign-in token expired");
 if(claims.iat&&claims.iat>secs+skew)throw new Error("Sign-in token is from the future");
 if(!claims.email||claims.email_verified!==true&&claims.email_verified!=="true")throw new Error("Google account email is not verified");
 if(typeof claims.sub!=="string"||!claims.sub.trim())throw new Error("Google account ID is missing");
 return {sub:claims.sub,email:String(claims.email).toLowerCase(),name:claims.name?String(claims.name).slice(0,160):"",picture:claims.picture?String(claims.picture):""};
}
