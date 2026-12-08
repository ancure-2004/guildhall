/**
 * Shared install context types for adapter installers.
 */
export type InstallContext = {
  /** The Home repo root. */
  homeRoot: string;
  /** The user's home folder, from HOME. */
  userHome: string;
};

/**
 * What the Rails need: the Home; for a Worker folder given by hand, the Project's real git folder (`gitDir`), which its `.git` is
 * checked against before git runs there; and `copy` for a Ticket's copy the Runner made, where no git runs at all.
 */
export type WorkerHooksContext = Pick<InstallContext, "homeRoot"> & { gitDir?: string; copy?: boolean };
