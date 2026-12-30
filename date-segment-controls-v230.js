// Ver.230: segmented keyboard controller for native date and datetime-local inputs.
// Origin attaches it inside its Shadow DOM through window.WorkBoardDateSegments.
// 指で使う端末では数字の入力欄に分けず、欄の全体を押すと端末の日付の選択が開く形にする。
// iPhoneでは showPicker() と click() で開けない（WebKit 261703）ため、本物の欄を透明にして上に重ね、指で直接押してもらう。
(function installDateSegmentControlsV230() {
  const SELECTOR = 'input[type="date"], input[type="datetime-local"]';
  const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';
  const EMPTY = { date: "日付を選ぶ", "datetime-local": "日時を選ぶ", time: "時刻を選ぶ" };
  const DATE_MIN = "1900-01-01";
  const DATE_MAX = "9999-12-31";

  function digits(value, maxLength) {
    return String(value || "").normalize("NFKC").replace(/\D/g, "").slice(0, maxLength);
  }

  function pad2(value) {
    const clean = digits(value, 2);
    return clean ? clean.padStart(2, "0") : "";
  }

  function isValidDateParts(year, month, day) {
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);
    if (!/^\d{4}$/.test(year) || y < 1900 || y > 9999) return false;
    if (m < 1 || m > 12 || d < 1 || d > 31) return false;
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y
      && date.getUTCMonth() === m - 1
      && date.getUTCDate() === d;
  }

  function isValidTimeParts(hour, minute) {
    return /^\d{2}$/.test(hour)
      && /^\d{2}$/.test(minute)
      && Number(hour) >= 0
      && Number(hour) <= 23
      && Number(minute) >= 0
      && Number(minute) <= 59;
  }

  function pickerIcon() {
    return `
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="M7 2.75v3M17 2.75v3M4.5 8.25h15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        <rect x="3.5" y="4.75" width="17" height="15.75" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8" />
        <path d="M7.5 11.75h.01M12 11.75h.01M16.5 11.75h.01M7.5 15.75h.01M12 15.75h.01M16.5 15.75h.01" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
      </svg>`;
  }

  function makeField(className, maxLength, placeholder, ariaLabel) {
    const field = document.createElement("input");
    field.type = "text";
    field.className = `date-segment-input-v127 ${className}`;
    field.maxLength = maxLength;
    field.inputMode = "numeric";
    field.autocomplete = "off";
    field.spellcheck = false;
    field.placeholder = placeholder;
    field.setAttribute("aria-label", ariaLabel);
    return field;
  }

  function makeSeparator(text, extraClass = "") {
    const separator = document.createElement("span");
    separator.className = `date-segment-separator-v127 ${extraClass}`.trim();
    separator.textContent = text;
    separator.setAttribute("aria-hidden", "true");
    return separator;
  }

  function getBaseLabel(input) {
    if (input?.id === "taskStartDateV167") return "開始日";
    const label = input.closest("label");
    if (!label) return "日付";
    const directText = [...label.childNodes]
      .filter(node => node.nodeType === Node.TEXT_NODE)
      .map(node => node.textContent || "")
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    return directText || "日付";
  }

  const byTouch = () => window.matchMedia("(hover:none) and (pointer:coarse)").matches;

  function touchText(value) {
    if (/^\d{2}:\d{2}/.test(value)) return value.slice(0, 5);
    const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/);
    if (!match) return "";
    const [, year, month, day, time] = match, date = new Date(Number(year), Number(month) - 1, Number(day));
    const sameYear = Number(year) === new Date().getFullYear();
    return `${sameYear ? "" : `${year}年`}${Number(month)}月${Number(day)}日（${"日月火水木金土"[date.getDay()]}）${time ? ` ${time}` : ""}`;
  }

  function buildTouchControl(source) {
    const wrapper = document.createElement("div"), text = document.createElement("span");
    wrapper.className = "date-touch-control";
    text.className = "date-touch-text";
    text.setAttribute("aria-hidden", "true");
    const mark = document.createElement("span");
    mark.className = "date-touch-mark";
    mark.innerHTML = source.type === "time" ? CLOCK : pickerIcon();
    source.before(wrapper);
    wrapper.append(mark, text, source);
    if (!source.closest("label") && !source.getAttribute("aria-label")) source.setAttribute("aria-label", "日付");
    const show = () => {
      text.textContent = touchText(source.value) || EMPTY[source.type];
      wrapper.classList.toggle("is-empty", !source.value);
    };
    source.addEventListener("input", show);
    source.addEventListener("change", show);
    show();
  }

  function buildControl(source) {
    if (!source || source.dataset.dateSegmentV127 === "true") return;
    if (source.closest?.(".date-segment-control-v127")) {
      source.dataset.dateSegmentV127 = "true";
      return;
    }
    const parent = source.parentNode;
    if (!parent) return;
    source.dataset.dateSegmentV127 = "true";
    if (byTouch()) return buildTouchControl(source);

    const kind = source.type;
    const hasTime = kind === "datetime-local";
    const baseLabel = getBaseLabel(source);
    const wrapper = document.createElement("div");
    wrapper.className = `date-segment-control-v127 ${hasTime ? "date-segment-datetime-v127" : "date-segment-date-v127"}`;
    wrapper.dataset.dirty = "false";
    wrapper.setAttribute("role", "group");
    wrapper.setAttribute("aria-label", baseLabel);

    const year = makeField("date-segment-year-v127", 4, "年", `${baseLabel} 年`);
    const month = makeField("date-segment-two-v127", 2, "月", `${baseLabel} 月`);
    const day = makeField("date-segment-two-v127", 2, "日", `${baseLabel} 日`);
    const fields = [year, month, day];

    wrapper.append(year, makeSeparator("/"), month, makeSeparator("/"), day);

    let hour = null;
    let minute = null;
    if (hasTime) {
      hour = makeField("date-segment-two-v127", 2, "時", `${baseLabel} 時`);
      minute = makeField("date-segment-two-v127", 2, "分", `${baseLabel} 分`);
      fields.push(hour, minute);
      wrapper.append(makeSeparator("", "date-segment-spacer-v127"), hour, makeSeparator(":"), minute);
    }

    const pickerButton = document.createElement("button");
    pickerButton.type = "button";
    pickerButton.className = "date-segment-picker-v127";
    pickerButton.innerHTML = pickerIcon();
    pickerButton.title = "カレンダーから選択";
    pickerButton.setAttribute("aria-label", `${baseLabel}をカレンダーから選択`);
    wrapper.appendChild(pickerButton);

    if (source.parentNode !== parent) {
      delete source.dataset.dateSegmentV127;
      return;
    }
    parent.insertBefore(wrapper, source);
    wrapper.appendChild(source);
    source.classList.add("date-native-source-v127");
    source.removeAttribute("maxlength");
    source.removeAttribute("readonly");
    source.readOnly = false;
    source.tabIndex = -1;
    source.min = kind === "date" ? DATE_MIN : `${DATE_MIN}T00:00`;
    source.max = kind === "date" ? DATE_MAX : `${DATE_MAX}T23:59`;

    function syncFromSource(force = false) {
      if (!force && wrapper.dataset.dirty === "true") return;
      const value = String(source.value || "");
      const match = hasTime
        ? value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
        : value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      year.value = match?.[1] || "";
      month.value = match?.[2] || "";
      day.value = match?.[3] || "";
      if (hasTime) {
        hour.value = match?.[4] || "";
        minute.value = match?.[5] || "";
      }
      wrapper.dataset.dirty = "false";
      wrapper.classList.remove("is-invalid");
    }

    // Inside a Shadow DOM, document.activeElement is only the host element.
    const focusedElement = () => wrapper.getRootNode().activeElement;

    function dispatchSourceEvents(previousValue) {
      if (source.value === previousValue) return;
      source.dispatchEvent(new Event("input", { bubbles: true }));
      source.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function commitSegments({ pad = false } = {}) {
      if (pad) {
        month.value = pad2(month.value);
        day.value = pad2(day.value);
        if (hasTime) {
          hour.value = pad2(hour.value);
          minute.value = pad2(minute.value);
        }
      }

      const allEmpty = fields.every(field => !field.value);
      if (allEmpty) {
        const previousValue = source.value;
        source.value = "";
        wrapper.dataset.dirty = "false";
        wrapper.classList.remove("is-invalid");
        dispatchSourceEvents(previousValue);
        return true;
      }

      const validDate = isValidDateParts(year.value, month.value, day.value);
      const validTime = !hasTime || isValidTimeParts(hour.value, minute.value);
      if (!validDate || !validTime) {
        source.value = "";
        wrapper.classList.toggle("is-invalid", pad);
        return false;
      }

      const nextValue = hasTime
        ? `${year.value}-${month.value}-${day.value}T${hour.value}:${minute.value}`
        : `${year.value}-${month.value}-${day.value}`;
      const previousValue = source.value;
      source.value = nextValue;
      wrapper.dataset.dirty = "false";
      wrapper.classList.remove("is-invalid");
      dispatchSourceEvents(previousValue);
      return true;
    }

    fields.forEach((field, index) => {
      field.addEventListener("focus", () => {
        if (wrapper.dataset.dirty !== "true") syncFromSource(true);
        // Select at once so fast typing replaces the old value; select again after a click,
        // unless something was already typed.
        field.select();
        const focusedValue = field.value;
        requestAnimationFrame(() => {
          if (focusedElement() === field && field.value === focusedValue) field.select();
        });
      });

      field.addEventListener("input", () => {
        field.value = digits(field.value, field.maxLength);
        wrapper.dataset.dirty = "true";
        wrapper.classList.remove("is-invalid");
        const complete = fields.every(item => item.value.length === item.maxLength);
        if (complete) commitSegments();
        if (field.value.length === field.maxLength && index < fields.length - 1) fields[index + 1].focus();
      });

      field.addEventListener("keydown", event => {
        if (["/", "-", ".", ":", " "].includes(event.key)) {
          event.preventDefault();
          fields[Math.min(index + 1, fields.length - 1)].focus();
          return;
        }
        if (event.key === "ArrowRight" && field.selectionStart === field.value.length && index < fields.length - 1) {
          event.preventDefault();
          fields[index + 1].focus();
          return;
        }
        if (event.key === "ArrowLeft" && field.selectionStart === 0 && index > 0) {
          event.preventDefault();
          fields[index - 1].focus();
          return;
        }
        if (event.key === "Backspace" && !field.value && index > 0) {
          event.preventDefault();
          const previous = fields[index - 1];
          previous.focus();
          previous.value = previous.value.slice(0, -1);
          wrapper.dataset.dirty = "true";
        }
      });

      field.addEventListener("paste", event => {
        const raw = event.clipboardData?.getData("text") || "";
        const clean = digits(raw, hasTime ? 12 : 8);
        const requiredLength = hasTime ? 12 : 8;
        if (clean.length !== requiredLength) return;
        event.preventDefault();
        year.value = clean.slice(0, 4);
        month.value = clean.slice(4, 6);
        day.value = clean.slice(6, 8);
        if (hasTime) {
          hour.value = clean.slice(8, 10);
          minute.value = clean.slice(10, 12);
        }
        wrapper.dataset.dirty = "true";
        commitSegments();
      });
    });

    wrapper.addEventListener("focusout", () => {
      setTimeout(() => {
        if (!wrapper.contains(focusedElement()) && wrapper.dataset.dirty === "true") commitSegments({ pad: true });
      }, 0);
    });

    pickerButton.addEventListener("click", () => {
      if (wrapper.dataset.dirty === "true") commitSegments({ pad: true });
      try {
        if (typeof source.showPicker === "function") source.showPicker();
        else source.click();
      } catch {
        source.click();
      }
    });

    source.addEventListener("change", () => syncFromSource(true));
    source.addEventListener("invalid", event => {
      event.preventDefault();
      wrapper.classList.add("is-invalid");
      const target = fields.find(field => !field.value) || fields[0];
      target.focus();
    });

    wrapper.__syncDateSegmentsV127 = () => syncFromSource(true);
    wrapper.__commitDateSegments = () => wrapper.dataset.dirty !== "true" || commitSegments({ pad: true });
    syncFromSource(true);
  }

  function patchAll(root) {
    // iPhoneの時刻の欄は、空のとき何も表示しない。触れる端末では、日付と同じ見た目にする。
    root.querySelectorAll(byTouch() ? `${SELECTOR}, input[type="time"]` : SELECTOR).forEach(buildControl);
  }

  window.WorkBoardDateSegments = Object.freeze({
    attach: patchAll,
    // A programmatic change must also update the visible segments.
    setValue(source, value) {
      source.value = value;
      source.dispatchEvent(new Event("change", { bubbles: true }));
    },
    // Returns the first source whose visible segments are incomplete or invalid.
    // Such a source is empty, so saving without this check would drop the typed date.
    findInvalid(root) {
      return [...root.querySelectorAll(".date-segment-control-v127")]
        .filter(wrapper => !wrapper.__commitDateSegments())
        .map(wrapper => wrapper.querySelector(".date-native-source-v127"))
        .find(source => !source.disabled) || null;
    },
    // The native source is visually hidden; focus and messages belong to its segments.
    presentation(source) {
      const touch = source.closest(".date-touch-control");
      if (touch) return { wrapper: touch, field: source };
      const wrapper = source.closest(".date-segment-control-v127");
      return wrapper ? { wrapper, field: wrapper.querySelector(".date-segment-input-v127") } : null;
    }
  });
})();
