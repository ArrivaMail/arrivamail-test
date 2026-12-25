export interface WaitOptions {
  /** Milliseconds. Default 60000. */
  timeout?: number;
  /** Only an email whose subject contains this text or matches this pattern. */
  subject?: string | RegExp;
  /** Only an email from an address that contains this text or matches this pattern. */
  from?: string | RegExp;
}
export interface TestEmail {
  id: string; subject: string; from: string | null; to: string[];
  text: string; html: string | null; receivedAt: string; raw: unknown;
}
export declare class TestInbox {
  readonly id: string;
  readonly address: string;
  waitForEmail(options?: WaitOptions): Promise<TestEmail>;
  waitForCode(options?: WaitOptions): Promise<string>;
  waitForLink(options?: WaitOptions): Promise<string>;
  simulate(scenario?: "code" | "link" | "invoice" | "tracking" | "calendar"): Promise<void>;
}
export declare class ArrivaMailTestError extends Error {
  code: string | null; status: number | null; nextAction: string | null;
}
export declare function createInbox(options?: { apiKey?: string }): Promise<TestInbox>;
export default createInbox;
