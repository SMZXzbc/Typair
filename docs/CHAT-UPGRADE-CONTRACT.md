# Chat upgrade implementation contract

Current run: artifacts/quote-stickers/integration-20261017. Original chat-upgrade evidence remains in artifacts/chat-upgrade/20261016T141307+0800. Keep existing data, V4 startup, branding, auth and home/profile intact. Default layout duo; optional context and paper. No draft text persistence. Current original-sticker and soft-halo specification: [QUOTE-STICKERS.md](QUOTE-STICKERS.md).

## Wire format

Existing message fields remain. Every enriched message adds `kind` (text/sticker/image/voice), `stickerId` (string or null), `media` (array), `replyTo` (object or null), `reactions` (array of {emoji,userIds}), `effect` (string or null). Media: {id,kind,mime,width,height,durationMs,size}. Reply: {id,senderId,text,available}; server-derived readable text only, never copied inaccessible social-reference data. Legacy messages default to kind text.

POST /api/conversations/:id/messages accepts existing fields plus stickerId, mediaIds, replyToMessageId. Text may be empty for sticker/media. One kind per message; image up to 9, voice one, sticker one. Client-message idempotency includes all content fields, and same id with different content returns 409. Responses and SSE message.created include enriched message. Image/voice captions are text. Media immutable after binding. Message summary uses readable fallbacks.

POST /api/conversations/:id/media?kind=image|voice accepts binary bytes, content-type; image decode/reencode with sharp and limits; voice canonical PCM WAV (mono, 16kHz, 16bit, <=60s), parse/validate/rebuild header. GET /api/chat/media/:id requires membership; before binding uploader only, after binding conversation members. Reauthenticate and recheck room status after body read.

Images accept PNG/JPEG/WebP (8MB, at most 9 per message). POST /api/chat/media/:id/discard {} deletes owner's unbound attachment; unknown/nonowner 404, bound 409. Partial upload failure and preview cancellation discard known pending IDs. Unbound orphans expire after 24h. Creation mutation tombstones prevent a removed box item/codeword being resurrected by a delayed retry. Normal text can still contain keyboard-entered Unicode emoji.

POST /api/conversations/:id/messages/:messageId/reaction {emoji} replaces own reaction; empty removes. Value must be one of the 48 original sticker IDs. Legacy Unicode reactions remain readable and removable. SSE `chat.changed` {conversationId,messageId?} triggers reload without replaying send animation.

GET /api/conversations/:id/search?q=... searches formal text and readable rich-content labels only, returns {messages}, max 50. Reuse existing around-message pagination for context.

GET /api/conversations/:id/expressions returns {expressions:[{id,ownerId,kind,value,label}]} filtered to active original stickers. POST same path {kind:sticker,value:originalStickerId,label,clientKey}. POST /expressions/:expressionId/delete {} owner only. Legacy stored items are preserved but hidden. No automatic draft collection. Shared box is visible to members only.

GET /api/conversations/:id/codewords returns {codewords:[{id,ownerId,phrase,effect,acceptedBy,enabled}]}. POST same path {phrase,effect:moon|stars|hug,clientKey}; creator auto accepts. POST /codewords/:id/accept {accepted:boolean}; POST /codewords/:id/delete {} owner only. Enabled only after all current members (at least two) consent. Effect is emitted only on new confirmed formal send whose text matches phrase; never on draft/retry/read.

GET /api/chat/preferences returns {layout:duo|context|paper,favoriteEmoji:[],recentEmoji:[],favoriteStickers:[],recentStickers:[],stickerPack:jelly|doodle}. PATCH or POST changes submitted known fields only. Sticker lists contain active original IDs only, at most 48; deprecated emoji arrays return empty. Per-account values, no draft text.

POST /api/conversations/:id/live-reaction {clientId,emoji} accepts any of the 48 original sticker IDs, only both live; throttle per sender 1200ms; SSE `chat.live-reaction` {eventId,conversationId,userId,emoji} to live connections. Memory only, no history. Clients deduplicate events and show the soft-halo overlay in the destination card.

Presence POST extends shareDraft:boolean (default true), connection scoped. Turning false clears that connection's draft immediately, publish draft.cleared. visibleDraft excludes private connections. Draft POST from private connection rejected (409 PRIVATE_DRAFT). Presence response/event includes peerSharing boolean; bothPresent still actual foreground live presence. Private text client memory only. Resume explicitly shares current text.

## Shared assets

web/chat-catalog.js exports STICKER_PACKS, STICKERS (id,pack,label,keywords,file), QUICK_REACTIONS, LIVE_REACTIONS and safe asset/label resolvers. STICKERS contains 24 jelly and 24 doodle PNGs; retired EMOJI_CATEGORIES is empty. New IDs use jelly-hug / doodle-hug etc. Runtime PNGs are 512 square; build-quote-stickers.mjs derives them from approved 1254px masters. sync-chat-assets.mjs generates native types and copies identical bytes. Server imports the same active catalog. Sixteen legacy SVGs and labels remain read-only history compatibility; new submissions cannot select them. Brand assets remain unchanged.

## Acceptance

Web and native parity; compact clear duo, two optional layouts, keyboard/picker send visible at 320/390 widths, private-draft wire gate, cursor-safe emoji/IME/grapheme delete, richer picker/recent/favorites/search, sticker preview/caption/explicit-send, formal replace/remove reactions, shared expressions ownership, mutually agreed codewords, reply/context/search, authenticated image/voice preview/retry/gallery/playback, reduced-motion and cleanup, existing text/idempotency/history/social ACL unchanged. Test isolated accounts in memory/random ports; never send or mutate real users. Back up persistent SQLite before controlled service restart and verify data counts. Native SDK build + signed HAP, USB device limitations reported honestly.
