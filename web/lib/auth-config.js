// Google OAuth Web client ID (a public value). Leave empty to keep sign-in off: the planner
// then stays open for editing as before, and members and access tokens are unavailable.
// The client's authorized JavaScript origins must include the Site URL.
export const googleClientId="778420112028-oo0daln3ajgg89k86gsblseqr8hagvq5.apps.googleusercontent.com";

export const authEnabled=()=>!!googleClientId;
