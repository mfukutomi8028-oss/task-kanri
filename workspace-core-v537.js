// ToDoの表示順（未完了、当日の完了、前の日までの完了）を1か所で決める。読むだけで、保存や画面には触れない。
import { todoSegment } from './todo-sync-v136.js';

export function selectVisibleTodos(raw, normalizedOwner, localDateISO) {
  return [
    ...todoSegment(raw, normalizedOwner, 'open', localDateISO),
    ...todoSegment(raw, normalizedOwner, 'completed-today', localDateISO),
    ...todoSegment(raw, normalizedOwner, 'completed-earlier', localDateISO)
  ];
}
