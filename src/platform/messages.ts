import { z } from 'zod';

/** The only message TabMind's pages send. Validated on arrival, with the sender. */
export const MessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('open-organizer'), route: z.string().max(200).regex(/^#\/[\w/-]*$/).default('#/tabs'), demo: z.boolean().default(false) }),
]);
export type Message = z.input<typeof MessageSchema>;
/** One-time search text handed from the popup. Kept out of the address so it never reaches browser history. */
export const PENDING_QUERY = 'pendingQuery';
