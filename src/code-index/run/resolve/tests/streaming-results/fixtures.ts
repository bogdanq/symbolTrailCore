import { EventEmitter } from "node:events";
import type { SemanticRequest, SemanticResponse } from "../../protocol.ts";

export class Channel extends EventEmitter {
  readonly requests: SemanticRequest[] = [];

  send(
    message: SemanticRequest,
    callback: (error: Error | null) => void,
  ): void {
    this.requests.push(message);
    callback(null);
  }

  result(seq: number): void {
    const message: SemanticResponse = {
      type: "done",
      result: {
        seq,
        facts: [
          {
            role: "call",
            name: "external",
            symbol: `call-${seq}`,
            line: 1,
            lib: { pkg: "outside", name: "external", i: 0 },
          },
        ],
        libs: [
          { pkg: "outside", name: "external", signature: `(${seq}) => number` },
        ],
        elapsedMs: 1,
      },
    };

    this.emit("message", message);
  }
}
