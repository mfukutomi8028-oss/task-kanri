// Ver.252: task comment interactions. Reaction writes keep expected-base protection, block non-online writes, and use the signed-in board connection.
(function installCommentInteractionsV215() {
  const REACTIONS = [
    { emoji: "👍", label: "了解・賛同" },
    { emoji: "✅", label: "確認・対応済み" },
    { emoji: "👀", label: "確認中・見ています" },
    { emoji: "🙏", label: "ありがとう・お願いします" },
    { emoji: "🎉", label: "完了・お疲れさま" }
  ];
  const ALLOWED = new Set(REACTIONS.map(item => item.emoji));
  const busy = new Set();

  function sanitizeRoomId(value) {
    return String(value || "default").replace(/[.#$/\[\]]/g, "-").slice(0, 60);
  }

  function roomId() {
    const query = new URLSearchParams(location.search).get("room");
    return sanitizeRoomId(query || localStorage.getItem("systemTaskRoomId") || "default");
  }

  function currentUser() {
    return String(localStorage.getItem("systemTaskUser") || "").normalize("NFKC").replace(/\s+/g, "").slice(0, 12);
  }

  function tasksCacheKey() {
    return `system-task-tasks:${roomId()}`;
  }

  // ログインして使うときは端末に控えを残さず、保存できたばかりのタスクだけを、画面を開いている間だけ覚える。
  const confirmedTasks = new Map(), keepsInMemory = () => Boolean(window.WorkBoardSession?.current?.()?.account);

  function readCachedTasks() {
    if (keepsInMemory()) return [...confirmedTasks.values()];
    try {
      const value = JSON.parse(localStorage.getItem(tasksCacheKey()) || "[]");
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }

  // A successful transaction may be acknowledged before the onValue snapshot.
  // Keep only its revision as a short-lived display hint, never a second task store.
  let lastConfirmedCommentWrite = null;

  function rememberConfirmedCommentWrite(taskId, saved) {
    const revision = Number(saved?.revision);
    if (!Number.isSafeInteger(revision) || revision < 0) return;
    lastConfirmedCommentWrite = { room: roomId(), taskId, revision, at: Date.now() };
  }

  function readCurrentCommentTask(taskId) {
    // The subscribed task remains authoritative. A just-acknowledged
    // write may briefly be newer than that subscription; paint only the exact
    // confirmed revision already saved in the existing local cache.
    const canonical = window.WorkBoardPaletteBridge?.readCommentTask;
    if (typeof canonical !== "function") {
      return readCachedTasks().find(item => String(item?.id || "") === taskId) || null;
    }
    const task = canonical(taskId);
    const confirmed = lastConfirmedCommentWrite;
    if (!confirmed) return task;
    if (confirmed.room !== roomId() || confirmed.taskId !== taskId
        || Date.now() - confirmed.at > 30_000 || !task
        || Number(task.revision || 0) >= confirmed.revision) {
      lastConfirmedCommentWrite = null;
      return task;
    }
    const cached = readCachedTasks().find(item => String(item?.id || "") === taskId);
    return Number(cached?.revision) === confirmed.revision ? cached : task;
  }

  function writeCachedTask(taskId, record) {
    if (!record) return;
    if (keepsInMemory()) return void confirmedTasks.set(taskId, { id: taskId, ...record });
    try {
      const tasks = readCachedTasks();
      const index = tasks.findIndex(item => String(item?.id || "") === taskId);
      const next = { id: taskId, ...record };
      if (index >= 0) tasks[index] = next;
      else tasks.unshift(next);
      localStorage.setItem(tasksCacheKey(), JSON.stringify(tasks));
    } catch {}
  }

  function normalizeReactionUsers(value) {
    const source = Array.isArray(value) ? value : Object.values(value && typeof value === "object" ? value : {});
    const result = [];
    source.forEach(item => {
      const user = String(item || "").normalize("NFKC").replace(/\s+/g, "").slice(0, 12);
      if (user && !result.includes(user)) result.push(user);
    });
    return result;
  }

  function reactionMap(comment) {
    const input = comment?.reactions && typeof comment.reactions === "object" ? comment.reactions : {};
    const output = {};
    REACTIONS.forEach(({ emoji }) => {
      const users = normalizeReactionUsers(input[emoji]);
      if (users.length) output[emoji] = users;
    });
    return output;
  }

  function decodeReply(comment) {
    const rawText = String(comment?.text || "");
    const direct = String(comment?.replyTo || "").trim();
    if (direct) return { replyTo: direct, text: rawText };
    const match = rawText.match(/^\[\[wb-reply:([A-Za-z0-9_-]{1,120})\]\]\s*/);
    return match ? { replyTo: match[1], text: rawText.slice(match[0].length) } : { replyTo: "", text: rawText };
  }

  function cleanEventId(...parts) {
    return String(parts.filter(value => value !== "" && value !== null && value !== undefined).join("_"))
      .replace(/[.#$/\[\]]/g, "-")
      .slice(0, 180);
  }

  async function deliverPersonal(recipient, id, event) {
    const workflow = window.WorkBoardWorkflowV152;
    if (!recipient || recipient === event.actor || !workflow?.writeInboxEvent) return { ok: true, skipped: true };
    try {
      return await workflow.writeInboxEvent(recipient, id, event);
    } catch (error) {
      console.warn("Personal inbox notification failed", error);
      return { ok: false, error };
    }
  }

  // Firebase can encode sparse comment lists as numeric-key objects.
  // A shared reader keeps decoration, replies and reactions consistent.
  function commentRecords(value) {
    if (Array.isArray(value)) return value.filter(item => item && typeof item === "object");
    if (!value || typeof value !== "object") return [];
    return Object.entries(value)
      .sort(([a], [b]) => /^\d+$/.test(a) && /^\d+$/.test(b)
        ? Number(a) - Number(b) : a.localeCompare(b))
      .map(([, item]) => item)
      .filter(item => item && typeof item === "object");
  }

  function shortPreview(value, max = 72) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }

  async function firebase() {
    const session = await window.WorkBoardSession.ready;
    if (!session.account) throw new Error("firebase-config-unavailable");
    const { ref, runTransaction } = session.sdk.database;
    return { db: session.db, ref, runTransaction };
  }

  function showMessage(text, error = false) {
    window.WorkBoardPaletteBridge?.notify(text, error);
  }

  async function toggleReaction(taskId, commentIdValue, emoji, expectedPressed) {
    if (!taskId || !commentIdValue || !ALLOWED.has(emoji) || typeof expectedPressed !== "boolean") return;
    const user = currentUser();
    if (!user) return showMessage("現在のユーザーを選択してください", true);
    if (!window.firebaseConfig) {
      showMessage("リアクションは共同編集ONで利用できます。", true);
      return;
    }
    if (!isRemoteOnline()) {
      showMessage("共同データを保存できる状態ではありません。リアクションは変更していません。", true);
      return;
    }
    const operation = `${taskId}:${commentIdValue}:${emoji}:${user}`;
    if (busy.has(operation)) return;
    const intendedPressed = !expectedPressed;
    busy.add(operation);

    try {
      const api = await firebase();
      let missing = false;
      let conflict = false;
      const target = api.ref(api.db, `roomsV2/${roomId()}/shared/tasks/${taskId}`);
      const result = await api.runTransaction(target, current => {
        if (!current || !commentRecords(current.comments).length) { missing = true; return; }
        const currentComments = commentRecords(current.comments);
        const index = currentComments.findIndex(item => String(item?.id || "") === commentIdValue);
        if (index < 0) { missing = true; return; }
        const comments = currentComments.map(item => ({ ...item }));
        const comment = { ...comments[index] };
        const reactions = comment.reactions && typeof comment.reactions === "object" ? { ...comment.reactions } : {};
        const users = normalizeReactionUsers(reactions[emoji]);
        const currentPressed = users.includes(user);
        if (currentPressed !== expectedPressed) { conflict = true; return; }
        if (intendedPressed) users.push(user);
        else users.splice(users.indexOf(user), 1);
        if (users.length) reactions[emoji] = users;
        else delete reactions[emoji];
        comment.reactions = reactions;
        comments[index] = comment;
        const revision = Number.isSafeInteger(Number(current.revision)) && Number(current.revision) >= 0 ? Number(current.revision) : 0;
        return { ...current, comments, revision: revision + 1 };
      }, { applyLocally: false });

      const saved = result.snapshot?.val() || {};
      if (!result.committed) {
        if (saved && typeof saved === "object" && commentRecords(saved.comments).length) writeCachedTask(taskId, saved);
        if (conflict) {
          showMessage("別の端末でリアクションが更新されています。最新の状態を反映しました。", true);
          return;
        }
        if (missing) throw new Error("reaction-missing");
        throw new Error("reaction-transaction-aborted");
      }
      if (missing) throw new Error("reaction-missing");
      writeCachedTask(taskId, saved);
      rememberConfirmedCommentWrite(taskId, saved);
      const savedComment = commentRecords(saved.comments).find(item => String(item?.id || "") === commentIdValue);
      const added = normalizeReactionUsers(savedComment?.reactions?.[emoji]).includes(user);
      if (intendedPressed && added) {
        const recipient = String(savedComment?.author || "");
        const preview = shortPreview(decodeReply(savedComment || {}).text, 72);
        await deliverPersonal(recipient, cleanEventId("reaction", taskId, commentIdValue, emoji, user, Number(saved.revision || 0)), {
          taskId,
          type: "reaction",
          title: "コメントにリアクションがありました",
          body: `${user}：${emoji}${preview ? `「${preview}」` : ""}`,
          actor: user,
          createdAt: Date.now()
        });
      }
      return {ok:true};
    } catch (error) {
      console.warn("Comment reaction save failed", error);
      showMessage("リアクションを保存できませんでした。もう一度お試しください。", true);
      return {ok:false,error:String(error)};
    } finally {
      busy.delete(operation);
    }
  }

  function isRemoteOnline() {
    return Boolean(window.firebaseConfig) && window.WorkBoardPaletteBridge?.isOnline() === true;
  }

  window.WorkBoardOriginCommentBridge = Object.freeze({
    readTask:readCurrentCommentTask,
    // Share the canonical reply decoder and reaction normalization with Origin.
    readComments(taskId){
      const task=readCurrentCommentTask(taskId);
      return commentRecords(task?.comments).map(comment=>({...comment,...decodeReply(comment),reactions:reactionMap(comment)}));
    },
    reactions:REACTIONS.map(item=>({...item})),
    async dispatch(command={}) {
      if(command.ownerRoom!==roomId()||command.ownerUser!==currentUser())
        return {ok:false,error:'owner-mismatch'};
      const task=readCurrentCommentTask(command.id);
      if(!task||!commentRecords(task.comments).some(c=>String(c.id)===command.commentId))
        return {ok:false,error:'not-found'};
      if(command.type==='comment.reaction')
        return await toggleReaction(command.id,command.commentId,command.emoji,command.expectedPressed)||{ok:false,error:'unavailable'};
      return {ok:false,error:'unsupported-action'};
    }
  });

})();
