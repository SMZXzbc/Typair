// Message acknowledgements fence one submitted revision, never a newer draft.
export function preservesSharedDraft(message, draft) {
  if (!draft) return false;
  if (message.placement) return true;
  const fence = message.draftFence;
  return !!fence && (draft.clientId !== fence.clientId || draft.revision > fence.revision);
}

export function sentenceStatus(item) {
  return ({queued:'等待发送',sending:'发送中',unconfirmed:'未确认',failed:'未发出',editing:'正在修改 · 新草稿已暂存'})[item?.state] || '';
}

export function nextDraft(draft, parked = null) {
  const next = parked || {};
  return {...next, text:next.text || '',textMarks:next.textMarks || [],markUndo:next.markUndo || [],
    selection:next.selection || {start:0,end:0,direction:'forward',focused:!!draft.selection?.focused},
    revision:Math.max(next.revision || 0,draft.revision || 0),private:!!draft.private,
    initialized:true,awaitingInput:parked?!!parked.awaitingInput:true,sent:false,sending:false,error:'',pendingId:null,editingId:'',
    attachments:next.attachments || [],stickerId:next.stickerId || '',reply:next.reply || null,reference:next.reference || null};
}
