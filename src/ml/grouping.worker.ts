import { suggestGroups, type GroupItem } from '../domain/grouping';

export interface GroupRequest { items: GroupItem[]; vectors: [string, Float32Array][] | null; dismissed: string[][] }
export type GroupReply = { ok: true; result: ReturnType<typeof suggestGroups> } | { ok: false; message: string };

self.onmessage = ({ data }: MessageEvent<GroupRequest>) => {
  let reply: GroupReply;
  try {
    reply = { ok: true, result: suggestGroups(data.items, { dismissed: data.dismissed, ...(data.vectors ? { vectors: new Map(data.vectors) } : {}) }) };
  } catch (e) { reply = { ok: false, message: String((e as Error)?.message ?? e) }; }
  self.postMessage(reply);
};
