import { loadRootEnv, seed } from "./env";

/** Her koşudan önce temiz lig: 12 bot kulüp, fikstür, admin. */
export default function globalSetup() {
  loadRootEnv();
  seed("--reset");
}
