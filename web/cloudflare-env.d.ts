declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    INITIAL_OWNER_EMAIL?: string;
    BUCKET?: R2Bucket;
  }
}
