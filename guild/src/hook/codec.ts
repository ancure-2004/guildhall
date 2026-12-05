/**
 * Harness-neutral Hook Codec seam (Spec 0007, ADR 0013): translates
 * harness-specific hook payloads on stdin into canonical `HookInput` and
 * encodes canonical `HookOutput` decisions back to the harness.
 */
import { ADAPTER_NAMES, type AdapterName } from "../config.ts";
import type { HookOutput } from "./index.ts";
import { readHookInput, type HookInput } from "./input.ts";

export type HarnessName = AdapterName;

export type HookCodec = {
  decode(stdin: string): HookInput;
  encode(event: string, output: HookOutput): HookOutput;
};

/** Parse `--harness <agy|claude-code|opencode>` from hook CLI args, defaulting to `agy`. */
export function parseHarnessFlag(args: string[]): { harness: HarnessName } | { error: string } {
  let harness: HarnessName = "agy";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--harness") {
      const val = args[++i];
      if (!val || !(ADAPTER_NAMES as readonly string[]).includes(val)) {
        return { error: `unknown --harness value: ${val ?? "(missing)"}. Expected ${ADAPTER_NAMES.join("|")}.` };
      }
      harness = val as HarnessName;
    } else {
      return { error: `unknown option: ${args[i]}` };
    }
  }
  return { harness };
}

const AGY_CODEC: HookCodec = {
  decode: readHookInput,
  encode: (_event, output) => output,
};

/** Return the HookCodec for `harness`. */
export function codecFor(harness: HarnessName): HookCodec {
  void harness;
  return AGY_CODEC;
}
