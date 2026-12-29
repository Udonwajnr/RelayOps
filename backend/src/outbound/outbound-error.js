/** A failed outbound request. Messages are fixed text, safe to show and store. */
export class OutboundError extends Error {
  constructor(code, message, { cause } = {}) {
    super(message, { cause });
    this.name = 'OutboundError';
    this.code = code;
  }
}
