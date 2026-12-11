// Ver.252: task comment interactions. Reaction writes keep expected-base protection, block non-online writes, and retry transient Firebase module failures with a fresh module specifier.
(function installCommentInteractionsV215() {
  const boardStorage = () => window.WorkBoardStorageV1 ?? localStorage;
  const REACTIONS = [
    { emoji: "👍", label: "了解・賛同" },
    { emoji: "✅", label: "確認・対応済み" },
    { emoji: "👀", label: "確認中・見ています" },
    { emoji: "🙏", label: "ありがとう・お願いします" },
    { emoji: "🎉", label: "完了・お疲れさま" }
  ];
  const ALLOWED = new Set(REACTIONS.map(item => item.emoji));
  const FIREBASE_VERSION = "10.12.5";
  const LOCAL_REPLY_PREFIX = "[[wb-reply:";
  const busy = new Set();
  let patchTimer = 0;
  let firebasePromise = null;
  let firebaseImportRetry = 0;
  let replyTarget = null;
  let pickerOutsideClickBound = false;

  function sanitizeRoomId(value) {
    return String(value || "default").replace(/[.#$/\[\]]/g, "-").slice(0, 60);
  }

  function roomId() {
    const store=window.WorkBoardStorageV1;
    if(typeof store?.readScope==='function'){const scope=store.readScope();if(!scope)throw Error('Board account scope expired');return scope.roomId;}
    const query = new URLSearchParams(location.search).get("room");
    return sanitizeRoomId(query || boardStorage().getItem("systemTaskRoomId") || "default");
  }

  function currentUser() {
    if(typeof window.WorkBoardStorageV1?.readScope==='function')return window.WorkBoardStorageV1.readScope()?.displayName??'';
    const select = document.getElementById("currentUserSelect");
    return String(select?.value || boardStorage().getItem("systemTaskUser") || "").normalize("NFKC").replace(/\s+/g, "").slice(0, 12);
  }

  function tasksCacheKey() {
    return `system-task-tasks:${roomId()}`;
  }

  function readCachedTasks() {
    try {
      const value = JSON.parse(boardStorage().getItem(tasksCacheKey()) || "[]");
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
    // The subscribed Classic task remains authoritative. A just-acknowledged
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
    try {
      const tasks = readCachedTasks();
      const index = tasks.findIndex(item => String(item?.id || "") === taskId);
      const next = { id: taskId, ...record };
      if (index >= 0) tasks[index] = next;
      else tasks.unshift(next);
      boardStorage().setItem(tasksCacheKey(), JSON.stringify(tasks));
    } catch {}
  }

  function detailTaskId() {
    const detail = document.getElementById("detailBody");
    const key = detail?.querySelector?.('[data-action="delete"]')?.dataset?.operationKey || "";
    return key.startsWith("task-delete:") ? key.slice(12) : "";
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

  function commentId(comment) {
    return String(comment?.id || "");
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

  function commentsForTask(task) {
    return [...commentRecords(task?.comments)]
      .filter(comment => comment && typeof comment === "object" && commentId(comment))
      .sort((a, b) => Number(b?.createdAt || 0) - Number(a?.createdAt || 0));
  }

  function commentMap(task) {
    return new Map(commentsForTask(task).map(comment => [commentId(comment), comment]));
  }

  function reactionSignature(comment, user = currentUser()) {
    const map = reactionMap(comment);
    return `${commentId(comment)}|${user}|${REACTIONS.map(({ emoji }) => `${emoji}:${(map[emoji] || []).join(",")}`).join("|")}`;
  }

  function createChip(commentIdValue, emoji, users, user) {
    const button = document.createElement("button");
    const pressed = users.includes(user);
    button.type = "button";
    button.className = "comment-reaction-chip-v165";
    button.dataset.commentReactionId = commentIdValue;
    button.dataset.commentReactionEmoji = emoji;
    button.dataset.commentReactionExpectedPressed = pressed ? "true" : "false";
    button.setAttribute("aria-pressed", pressed ? "true" : "false");
    button.title = users.length ? `${users.join("、")}：${emoji}` : `${emoji} を追加`;
    button.append(document.createTextNode(emoji));
    if (users.length) {
      const count = document.createElement("span");
      count.textContent = String(users.length);
      button.append(count);
    }
    return button;
  }

  function createPicker(commentIdValue, map, user) {
    const picker = document.createElement("div");
    picker.className = "comment-reaction-picker-v165";
    picker.hidden = true;
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-label", "リアクションを選択");
    REACTIONS.forEach(({ emoji, label }) => {
      const button = document.createElement("button");
      const pressed = (map[emoji] || []).includes(user);
      button.type = "button";
      button.className = "comment-reaction-choice-v165";
      button.dataset.commentReactionId = commentIdValue;
      button.dataset.commentReactionEmoji = emoji;
      button.dataset.commentReactionExpectedPressed = pressed ? "true" : "false";
      button.title = label;
      button.setAttribute("aria-label", `${emoji} ${label}`);
      button.textContent = emoji;
      picker.append(button);
    });
    return picker;
  }

  function buildReactionUi(comment) {
    const id = commentId(comment);
    if (!id) return null;
    const user = currentUser();
    const map = reactionMap(comment);
    const wrap = document.createElement("div");
    wrap.className = "comment-reactions-v165";
    wrap.dataset.commentReactionsFor = id;
    wrap.dataset.reactionSignature = reactionSignature(comment, user);

    const chips = document.createElement("div");
    chips.className = "comment-reaction-chips-v165";
    REACTIONS.forEach(({ emoji }) => {
      const users = map[emoji] || [];
      if (users.length) chips.append(createChip(id, emoji, users, user));
    });

    const add = document.createElement("button");
    add.type = "button";
    add.className = "comment-reaction-add-v165";
    add.dataset.commentReactionPicker = id;
    add.setAttribute("aria-expanded", "false");
    add.textContent = "＋ リアクション";

    const picker = createPicker(id, map, user);
    wrap.append(chips, add, picker);
    return wrap;
  }

  function getCommentFeed(detail) {
    return detail?.querySelector('.task-comments-panel-v149 .history-list, .activity-comments-panel .history-list');
  }

  function assignCommentIds(feed, comments) {
    const nodes = [...feed.querySelectorAll('.activity-comment')];
    const unassigned = nodes.filter(node => !node.dataset.commentId);
    const unused = comments.filter(comment => !feed.querySelector(`.activity-comment[data-comment-id="${CSS.escape(commentId(comment))}"]`));
    if (unassigned.length === unused.length) {
      unassigned.forEach((node, index) => { node.dataset.commentId = commentId(unused[index]); });
    } else if (nodes.length === comments.length && nodes.every(node => !node.dataset.commentId)) {
      nodes.forEach((node, index) => { node.dataset.commentId = commentId(comments[index]); });
    }
  }

  function patchReactionUi(node, comment) {
    const expectedSignature = reactionSignature(comment);
    const previous = node.querySelector(":scope > .comment-reactions-v165");
    if (previous?.dataset.reactionSignature === expectedSignature) return;
    const ui = buildReactionUi(comment);
    if (!ui) return;
    if (previous) previous.replaceWith(ui);
    else node.querySelector(":scope > .activity-text")?.insertAdjacentElement("afterend", ui);
  }

  function rootIdFor(comment, map) {
    let current = comment;
    const visited = new Set();
    for (let depth = 0; depth < 8; depth += 1) {
      const id = commentId(current);
      if (!id || visited.has(id)) return commentId(comment);
      visited.add(id);
      const parentId = decodeReply(current).replyTo;
      if (!parentId || !map.has(parentId)) return id;
      current = map.get(parentId);
    }
    return commentId(comment);
  }

  function makeReplyAction(comment, repliesCount = 0) {
    const id = commentId(comment);
    const row = document.createElement('div');
    row.className = 'comment-thread-actions-v215';
    row.dataset.replyActionSignatureV215 = `${id}:${repliesCount}`;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'comment-reply-button-v215';
    button.dataset.commentReplyTarget = id;
    button.setAttribute('aria-label', `${String(comment?.author || 'コメント')}へ返信`);
    button.textContent = '返信';
    row.append(button);
    if (repliesCount > 0) {
      const count = document.createElement('span');
      count.className = 'comment-reply-count-v215';
      count.textContent = `返信 ${repliesCount}件`;
      row.append(count);
    }
    return row;
  }

  function patchCommentNode(node, comment, map, repliesCount = 0) {
    const id = commentId(comment);
    node.dataset.commentId = id;
    node.classList.toggle('comment-reply-item-v215', Boolean(decodeReply(comment).replyTo));
    const actionSignature = `${id}:${repliesCount}`;
    const oldAction = node.querySelector(':scope > .comment-thread-actions-v215');
    if (oldAction?.dataset.replyActionSignatureV215 !== actionSignature) {
      const action = makeReplyAction(comment, repliesCount);
      if (oldAction) oldAction.replaceWith(action);
      else node.append(action);
    }

    const reply = decodeReply(comment);
    let quote = node.querySelector(':scope > .comment-reply-context-v215');
    if (reply.replyTo) {
      const parent = map.get(reply.replyTo);
      const parentText = decodeReply(parent || {}).text;
      const preview = shortPreview(parentText, 58);
      const contextSignature = `${reply.replyTo}|${String(parent?.author || '')}|${preview}`;
      if (!quote) {
        quote = document.createElement('div');
        quote.className = 'comment-reply-context-v215';
        const text = node.querySelector(':scope > .activity-text');
        if (text) node.insertBefore(quote, text);
        else node.prepend(quote);
      }
      if (quote.dataset.replyContextSignatureV215 !== contextSignature) {
        quote.dataset.replyContextSignatureV215 = contextSignature;
        quote.innerHTML = `<strong>${escapeHtml(String(parent?.author || '元コメント'))}</strong><span>${escapeHtml(preview)}</span>`;
      }
    } else if (quote) {
      quote.remove();
    }

    if (!comment.replyTo && reply.replyTo && String(comment.text || '').startsWith(LOCAL_REPLY_PREFIX)) {
      const textNode = node.querySelector(':scope > .activity-text');
      if (textNode && textNode.textContent !== reply.text) textNode.textContent = reply.text;
    }

    patchReactionUi(node, comment);
  }

  function shortPreview(value, max = 72) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function patchThreads(detail, task) {
    const feed = getCommentFeed(detail);
    if (!feed) return;
    const comments = commentsForTask(task);
    if (!comments.length) return;
    assignCommentIds(feed, comments);

    const map = new Map(comments.map(comment => [commentId(comment), comment]));
    const nodeMap = new Map([...feed.querySelectorAll('.activity-comment[data-comment-id]')].map(node => [node.dataset.commentId, node]));
    if (!nodeMap.size) return;

    const roots = [];
    const repliesByRoot = new Map();
    comments.forEach(comment => {
      const reply = decodeReply(comment);
      const rootId = reply.replyTo && map.has(reply.replyTo) ? rootIdFor(comment, map) : commentId(comment);
      if (rootId === commentId(comment)) roots.push(comment);
      else {
        const list = repliesByRoot.get(rootId) || [];
        list.push(comment);
        repliesByRoot.set(rootId, list);
      }
    });
    repliesByRoot.forEach(list => list.sort((a, b) => Number(a?.createdAt || 0) - Number(b?.createdAt || 0)));

    const structureSignature = comments.map(comment => `${commentId(comment)}>${decodeReply(comment).replyTo}`).join('|');
    const alreadyThreaded = feed.dataset.commentThreadSignatureV215 === structureSignature
      && feed.querySelectorAll('.comment-thread-v215').length > 0
      && nodeMap.size === comments.length;

    if (alreadyThreaded) {
      roots.forEach(root => {
        const node = nodeMap.get(commentId(root));
        if (node) patchCommentNode(node, root, map, (repliesByRoot.get(commentId(root)) || []).length);
      });
      repliesByRoot.forEach(replies => replies.forEach(reply => {
        const node = nodeMap.get(commentId(reply));
        if (node) patchCommentNode(node, reply, map, 0);
      }));
      return;
    }

    const used = new Set();
    const fragment = document.createDocumentFragment();
    roots.forEach(root => {
      const rootId = commentId(root);
      const rootNode = nodeMap.get(rootId);
      if (!rootNode) return;
      used.add(rootId);
      const replies = repliesByRoot.get(rootId) || [];
      patchCommentNode(rootNode, root, map, replies.length);
      const thread = document.createElement('section');
      thread.className = 'comment-thread-v215';
      thread.dataset.threadRoot = rootId;
      thread.append(rootNode);
      if (replies.length) {
        const replyList = document.createElement('div');
        replyList.className = 'comment-reply-list-v215';
        replyList.setAttribute('aria-label', `${String(root?.author || 'コメント')}への返信`);
        replies.forEach(reply => {
          const replyId = commentId(reply);
          const node = nodeMap.get(replyId);
          if (!node) return;
          used.add(replyId);
          patchCommentNode(node, reply, map, 0);
          replyList.append(node);
        });
        if (replyList.childElementCount) thread.append(replyList);
      }
      fragment.append(thread);
    });

    comments.forEach(comment => {
      const id = commentId(comment);
      if (used.has(id)) return;
      const node = nodeMap.get(id);
      if (!node) return;
      patchCommentNode(node, comment, map, 0);
      const thread = document.createElement('section');
      thread.className = 'comment-thread-v215 comment-thread-orphan-v215';
      thread.dataset.threadRoot = id;
      thread.append(node);
      fragment.append(thread);
    });

    feed.replaceChildren(fragment);
    feed.dataset.commentThreadSignatureV215 = structureSignature;
  }

  function patchComposer(detail, task) {
    const form = detail.querySelector('.task-comments-panel-v149 .comment-form, #commentForm');
    if (!form) return;
    const textarea = form.querySelector('textarea');
    if (!textarea) return;
    textarea.placeholder = replyTarget?.taskId === String(task?.id || '') ? '返信内容を入力' : '対応状況や申し送りを入力';
    textarea.dataset.commentReplyComposerV215 = 'true';

    let hint = form.querySelector('.comment-submit-hint-v215');
    if (!hint) {
      hint = document.createElement('span');
      hint.className = 'comment-submit-hint-v215';
      hint.textContent = 'Ctrl / ⌘ + Enterで送信';
      form.append(hint);
    }

    const compose = form.closest('.task-comment-compose-v149') || form.parentElement;
    if (!compose) return;
    let banner = compose.querySelector(':scope > .comment-reply-compose-v215');
    const active = replyTarget?.taskId === String(task?.id || '');
    if (!active) {
      banner?.remove();
      return;
    }
    const target = commentMap(task).get(replyTarget.commentId);
    if (!target) {
      cancelReply();
      banner?.remove();
      return;
    }
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'comment-reply-compose-v215';
      compose.insertBefore(banner, form);
    }
    const preview = shortPreview(decodeReply(target).text, 88);
    const bannerSignature = `${commentId(target)}|${String(target.author || '')}|${preview}`;
    if (banner.dataset.replyComposeSignatureV215 !== bannerSignature) {
      banner.dataset.replyComposeSignatureV215 = bannerSignature;
      banner.innerHTML = `<div><small>REPLY</small><strong>${escapeHtml(String(target.author || 'コメント'))}さんへ返信</strong><span>${escapeHtml(preview)}</span></div><button type="button" data-cancel-comment-reply-v215 aria-label="返信をキャンセル">×</button>`;
    }
  }
  function patch() {
    const detail = document.getElementById("detailBody");
    if (!detail || detail.classList.contains("empty")) return;
    const taskId = detailTaskId();
    if (!taskId) return;
    const task = readCurrentCommentTask(taskId);
    if (!task) return;
    patchThreads(detail, task);
    patchComposer(detail, task);
  }

  function schedulePatch(delay = 40) {
    if (patchTimer) return;
    patchTimer = setTimeout(() => {
      patchTimer = 0;
      patch();
    }, delay);
  }

  async function firebase() {
    if (firebasePromise) return firebasePromise;
    const importRetry = firebaseImportRetry;
    const pending = (async () => {
      if (!window.firebaseConfig) throw new Error("firebase-config-unavailable");
      const retrySuffix = importRetry > 0 ? `?wb-retry=${importRetry}` : "";
      let appModule;
      let databaseModule;
      try {
        [appModule, databaseModule] = await Promise.all([
          import(`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-app.js${retrySuffix}`),
          import(`https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-database.js${retrySuffix}`)
        ]);
      } catch (error) {
        if (firebaseImportRetry === importRetry) firebaseImportRetry += 1;
        throw error;
      }
      const app = appModule.getApps().length ? appModule.getApp() : appModule.initializeApp(window.firebaseConfig);
      return {
        db: databaseModule.getDatabase(app),
        ref: databaseModule.ref,
        runTransaction: databaseModule.runTransaction
      };
    })();
    firebasePromise = pending;
    try {
      return await pending;
    } catch (error) {
      if (firebasePromise === pending) firebasePromise = null;
      throw error;
    }
  }

  function showMessage(text, error = false) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = text;
    toast.hidden = false;
    toast.classList.toggle("error", Boolean(error));
    clearTimeout(showMessage.timer);
    showMessage.timer = setTimeout(() => { toast.hidden = true; toast.classList.remove("error"); }, 2200);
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
    document.querySelectorAll(`[data-comment-reaction-id="${CSS.escape(commentIdValue)}"]`).forEach(button => { button.disabled = true; });

    try {
      const api = await firebase();
      let missing = false;
      let conflict = false;
      const target = api.ref(api.db, `rooms/${roomId()}/tasks/${taskId}`);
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
        schedulePatch(0);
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
      schedulePatch(0);
      return {ok:true};
    } catch (error) {
      console.warn("Comment reaction save failed", error);
      showMessage("リアクションを保存できませんでした。もう一度お試しください。", true);
      return {ok:false,error:String(error)};
    } finally {
      busy.delete(operation);
      document.querySelectorAll(`[data-comment-reaction-id="${CSS.escape(commentIdValue)}"]`).forEach(button => { button.disabled = false; });
    }
  }

  function openReply(commentIdValue) {
    const taskId = detailTaskId();
    const task = readCurrentCommentTask(taskId);
    const target = task ? commentMap(task).get(String(commentIdValue || '')) : null;
    if (!taskId || !target) return;
    replyTarget = { taskId, commentId: commentId(target) };
    schedulePatch(0);
    requestAnimationFrame(() => {
      const textarea = document.querySelector('#detailBody .task-comments-panel-v149 textarea, #detailBody #commentText');
      if (!textarea) return;
      textarea.dataset.allowProgrammaticFocusV156 = 'true';
      try { textarea.focus({ preventScroll: true }); } finally { delete textarea.dataset.allowProgrammaticFocusV156; }
    });
  }

  function cancelReply() {
    replyTarget = null;
    schedulePatch(0);
  }

  function generateReplyId() {
    if (globalThis.crypto?.randomUUID) return `reply-${crypto.randomUUID()}`;
    return `reply-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function isRemoteOnline() {
    return Boolean(window.firebaseConfig) && String(document.getElementById('connectionPill')?.textContent || '').includes('共同編集ON');
  }

  async function saveRemoteReply(taskId, parentId, text, type) {
    const user = currentUser();
    if (!user) throw new Error('current-user-missing');
    const api = await firebase();
    let missing = false;
    const target = api.ref(api.db, `rooms/${roomId()}/tasks/${taskId}`);
    const replyId = generateReplyId();
    const historyId = `history-${replyId.slice('reply-'.length)}`;
    const replyType = String(type || '作業メモ');
    const createdAt = Date.now();
    const result = await api.runTransaction(target, current => {
      if (!current) { missing = true; return; }
      const sourceComments = commentRecords(current.comments);
      if (!sourceComments.some(comment => String(comment?.id || '') === parentId)) { missing = true; return; }
      const comments = sourceComments.map(comment => ({ ...comment }));
      comments.push({ id: replyId, author: user, type: replyType, text, createdAt, replyTo: parentId });
      const history = [...(Array.isArray(current.history) ? current.history : []), {
        id: historyId,
        author: user,
        text: `${replyType}を追加しました。`,
        createdAt
      }].slice(-80);
      const revision = Number.isSafeInteger(Number(current.revision)) && Number(current.revision) >= 0 ? Number(current.revision) : 0;
      // A reply is a directed conversation event. Keep task update metadata unchanged so
      // the shared "全体のお知らせ" feed does not surface it as a room-wide update.
      return { ...current, comments, history, revision: revision + 1 };
    }, { applyLocally: false });
    if (!result.committed || missing) throw new Error('reply-conflict');
    const saved = result.snapshot?.val() || {};
    writeCachedTask(taskId, saved);
    rememberConfirmedCommentWrite(taskId, saved);
    const parent = commentRecords(saved.comments).find(comment => String(comment?.id || '') === parentId);
    const recipient = String(parent?.author || '');
    await deliverPersonal(recipient, cleanEventId('reply', taskId, replyId, recipient), {
      taskId,
      type: 'reply',
      title: 'コメントに返信がありました',
      body: `${user}：${shortPreview(text, 100)}`,
      actor: user,
      createdAt
    });
    return replyId;
  }

  async function handleReplySubmit(form, event) {
    if (!replyTarget) return false;
    const taskId = detailTaskId();
    if (!taskId || replyTarget.taskId !== taskId) { cancelReply(); return false; }
    const textarea = form.querySelector('textarea');
    const text = String(textarea?.value || '').trim();
    if (!text) return false;

    if (!isRemoteOnline()) {
      // A configured shared room that is still loading or degraded is read-only.
      // Stop before the app form can reject the write and clear the reply draft.
      if (window.firebaseConfig) {
        event.preventDefault();
        event.stopImmediatePropagation();
        showMessage('共同データを保存できる状態ではありません。返信内容は保持しています。', true);
        return true;
      }
      // Explicit local-only mode stays writable. Hand the directed parent to the
      // canonical app writer without embedding protocol markers into the body.
      if (textarea) textarea.dataset.commentReplyTargetV250 = replyTarget.commentId;
      return false;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    const type = form.querySelector('select')?.value || '作業メモ';
    const submit = form.querySelector('button[type="submit"]');
    if (submit) submit.disabled = true;
    try {
      await saveRemoteReply(taskId, replyTarget.commentId, text, type);
      if (textarea) textarea.value = '';
      cancelReply();
      showMessage('返信を追加しました');
      schedulePatch(0);
    } catch (error) {
      console.warn('Comment reply save failed', error);
      showMessage('返信を保存できませんでした。もう一度お試しください。', true);
    } finally {
      if (submit) submit.disabled = false;
    }
    return true;
  }

  function closePickers(except = null) {
    document.querySelectorAll(".comment-reaction-picker-v165:not([hidden])").forEach(picker => {
      if (picker === except) return;
      picker.hidden = true;
      picker.parentElement?.querySelector("[data-comment-reaction-picker]")?.setAttribute("aria-expanded", "false");
    });
    setPickerOutsideClick(Boolean(document.querySelector(".comment-reaction-picker-v165:not([hidden])")));
  }

  function handlePickerOutsideClick(event) {
    if (!document.querySelector(".comment-reaction-picker-v165:not([hidden])")) {
      setPickerOutsideClick(false);
      return;
    }
    if (!event.target.closest?.(".comment-reactions-v165")) closePickers();
  }

  function setPickerOutsideClick(active) {
    const next = Boolean(active);
    if (next === pickerOutsideClickBound) return;
    pickerOutsideClickBound = next;
    if (next) document.addEventListener("click", handlePickerOutsideClick, true);
    else document.removeEventListener("click", handlePickerOutsideClick, true);
  }

  function bindGlobalEvents(root) {
    root.addEventListener('submit', event => {
      const form = event.target.closest?.('#detailBody .comment-form, #detailBody #commentForm');
      if (!form || !replyTarget) return;
      handleReplySubmit(form, event);
    }, true);

    root.addEventListener("click", event => {
      // The tab adapter may move an existing comment feed without adding new
      // comments; entering the real comments tab is a semantic refresh signal.
      // Reuse the existing sidecar patch after the tab's own click handler.
      if (event.target.closest('.task-detail-tab-v149[data-tab="comments"]')) schedulePatch(0);
      const replyButton = event.target.closest('[data-comment-reply-target]');
      if (replyButton) {
        event.preventDefault();
        event.stopPropagation();
        openReply(replyButton.dataset.commentReplyTarget);
        return;
      }
      if (event.target.closest('[data-cancel-comment-reply-v215]')) {
        event.preventDefault();
        cancelReply();
        return;
      }

      const pickerButton = event.target.closest("[data-comment-reaction-picker]");
      if (pickerButton) {
        event.preventDefault();
        event.stopPropagation();
        const wrap = pickerButton.closest(".comment-reactions-v165");
        const picker = wrap?.querySelector(".comment-reaction-picker-v165");
        if (!picker) return;
        const opening = picker.hidden;
        closePickers(picker);
        picker.hidden = !opening;
        pickerButton.setAttribute("aria-expanded", opening ? "true" : "false");
        setPickerOutsideClick(opening);
        return;
      }

      const reactionButton = event.target.closest("[data-comment-reaction-id][data-comment-reaction-emoji]");
      if (reactionButton) {
        event.preventDefault();
        event.stopPropagation();
        const taskId = detailTaskId();
        const expectedValue = reactionButton.dataset.commentReactionExpectedPressed;
        closePickers();
        if (expectedValue !== "true" && expectedValue !== "false") {
          showMessage("リアクション状態を確認できませんでした。最新の状態を反映します。", true);
          schedulePatch(0);
          return;
        }
        toggleReaction(taskId, reactionButton.dataset.commentReactionId, reactionButton.dataset.commentReactionEmoji, expectedValue === "true");
        return;
      }

      if (!event.target.closest(".comment-reactions-v165")) closePickers();
    }, true);

    root.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        if (replyTarget) cancelReply();
        closePickers();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        const textarea = event.target.closest?.('#detailBody .comment-form textarea, #detailBody #commentText');
        if (!textarea) return;
        event.preventDefault();
        textarea.closest('form')?.requestSubmit();
      }
    });
  }

  const COMMENT_SURFACE_SELECTOR_V354 = ".task-comments-panel-v149, .activity-comments-panel, #commentForm, .comment-form, .activity-comment";
  const COMMENT_OWNED_SELECTOR_V354 = ".comment-thread-v215, .comment-reactions-v165, .comment-thread-actions-v215, .comment-reply-compose-v215, .comment-reply-context-v215";

  function mutationTouchesCommentSurfaceV354(mutation) {
    return [...mutation.addedNodes].some(node => {
      if (!(node instanceof Element)) return false;
      if (node.matches(COMMENT_OWNED_SELECTOR_V354)) return false;
      return node.matches(COMMENT_SURFACE_SELECTOR_V354) || Boolean(node.querySelector(COMMENT_SURFACE_SELECTOR_V354));
    });
  }

  // The canonical Firebase task snapshot is committed before its render frame.
  // Listen to the existing read-only bridge as well as DOM mutations so a
  // first remote comment cannot miss enhancement when the view mounts early.
  // Do not create a second data store or subscribe to Firebase here.
  let detachCanonicalTaskListener = null;
  function listenForCanonicalTaskChanges() {
    const bridge = window.WorkBoardPaletteBridge;
    if (detachCanonicalTaskListener || typeof bridge?.subscribe !== 'function') return;
    let lastTaskSignature = '';
    detachCanonicalTaskListener = bridge.subscribe(snapshot => {
      const id = detailTaskId();
      const task = Array.isArray(snapshot?.tasks)
        ? snapshot.tasks.find(item => item.id === id) : null;
      const signature = id && task
        ? [snapshot.roomId, snapshot.currentUser, id, task.revision].join(':') : '';
      if (signature === lastTaskSignature) return;
      lastTaskSignature = signature;
      if (signature) schedulePatch(0);
    });
  }

  function start() {
    const root = document.getElementById("detailBody");
    if (!root) return;
    new MutationObserver(mutations => {
      if (mutations.some(mutationTouchesCommentSurfaceV354)) schedulePatch();
    }).observe(root, { childList: true, subtree: true });
    bindGlobalEvents(root);
    listenForCanonicalTaskChanges();
    window.addEventListener('workboard:canonical-bridge-ready', listenForCanonicalTaskChanges, { once: true });
    document.addEventListener('workboard:local-reply-saved-v250', event => {
      const detail = event.detail || {};
      if (replyTarget?.taskId === String(detail.taskId || '') && replyTarget?.commentId === String(detail.replyTo || '')) {
        cancelReply();
      }
      schedulePatch(0);
    });
    schedulePatch(0);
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
      if(command.type!=='comment.reply'||!String(command.text||'').trim()||String(command.text).length>6000
        ||!['作業メモ','業者回答','確認依頼','申し送り'].includes(command.commentType))return {ok:false,error:'invalid-input'};
      if(!window.firebaseConfig)return window.WorkBoardPaletteBridge.dispatch({type:'task.comment',id:command.id,
        revision:task.revision,text:command.text,commentType:command.commentType,replyTo:command.commentId,
        ownerRoom:command.ownerRoom,ownerUser:command.ownerUser});
      if(!isRemoteOnline())return {ok:false,error:'unavailable'};
      try{return {ok:true,id:await saveRemoteReply(command.id,command.commentId,command.text,command.commentType)}}
      catch(error){return {ok:false,error:String(error)}}
    }
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();