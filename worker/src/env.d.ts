// Secrets aren't in wrangler.jsonc, so `wrangler types` can't see them.
interface Env {
  /** Testnet-only solver key (`wrangler secret put SOLVER_PRIVATE_KEY`). Unset = hosted solver off. */
  SOLVER_PRIVATE_KEY?: string;
}
