window.structAI = window.structAI || {};

window.structAI.save = function (key, json) {
    localStorage.setItem(key, json);
};

window.structAI.load = function (key) {
    return localStorage.getItem(key);
};

window.structAI.selectOnCoarsePointer = function () {
    if (!window.matchMedia("(pointer: coarse)").matches) {
        return;
    }

    setTimeout(() => {
        const input = document.activeElement;

        if (input instanceof HTMLInputElement) {
            input.select();
        }
    }, 0);
};

// Windows-style hotkeys: Alt+S / Alt+N / Alt+B click the button marked data-hotkey="s|n|b"
// (Save / Next / Back). Disabled buttons are ignored. The focused input is blurred first so a
// number that was just typed is committed to the model before the button runs.
window.structAI.hotkeys = {
    "KeyS": "s",
    "KeyN": "n",
    "KeyB": "b",
    "KeyJ": "j"
};

window.structAI.focusIfFine = function (el) {
    if (el && !window.matchMedia("(pointer: coarse)").matches) el.focus();
};

document.addEventListener("keydown", function (e) {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) {
        return;
    }

    const key = window.structAI.hotkeys[e.code];
    if (!key) {
        return;
    }

    const button = document.querySelector('button[data-hotkey="' + key + '"]');
    if (!button || button.disabled) {
        return;
    }

    e.preventDefault();

    if (document.activeElement && document.activeElement !== document.body) {
        document.activeElement.blur();
    }

    setTimeout(function () { button.click(); }, 30);
});

window.mgdInterop = window.mgdInterop || {};

window.mgdInterop._handle = null;      // file handle kept for the session so Save overwrites the same file
window.mgdInterop._handleJob = null;   // the job that handle belongs to

window.mgdInterop._types = [{ description: "MEMGEN data", accept: { "text/plain": [".mgd"] } }];

// Picker id: Chrome remembers the last folder per id (max 32 chars, letters/digits/_/-)
window.mgdInterop._pid = jobId =>
    jobId ? ("job-" + jobId).replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 32) : "mgd";

// MGD files are Latin-1 (as MgdFile.WriteAsync). Strings given to Blob/File/createWritable would be UTF-8.
window.mgdInterop._bytes = function (text) {
    const b = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        b[i] = c > 255 ? 63 : c;                       // '?' for anything Latin-1 cannot hold
    }
    return b;
};

window.mgdInterop._text = function (buffer) {
    const b = new Uint8Array(buffer);
    let s = "";
    for (let i = 0; i < b.length; i += 8192) {
        s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    }
    return s;
};

window.mgdInterop._canWrite = async function (handle) {
    const o = { mode: "readwrite" };
    try {
        return (await handle.queryPermission(o)) === "granted" ||
            (await handle.requestPermission(o)) === "granted";
    } catch { return false; }
};

window.mgdInterop.hasPickers = () => !!(window.showOpenFilePicker && window.showSaveFilePicker);

// Returns { name, text } or null if cancelled. Text is Latin-1 decoded, ready for MgdFile.Parse.
window.mgdInterop.open = async function (jobId) {
    try {
        const [handle] = await window.showOpenFilePicker({
            id: window.mgdInterop._pid(jobId),
            startIn: "downloads",
            types: window.mgdInterop._types          // "All files" stays available in the picker
        });
        const file = await handle.getFile();
        window.mgdInterop._handle = handle;
        window.mgdInterop._handleJob = file.name.replace(/\.mgd$/i, "");   // the job the app will switch to
        return { name: file.name, text: window.mgdInterop._text(await file.arrayBuffer()) };
    } catch (e) {
        if (e.name === "AbortError") return null;
        throw e;
    }
};

window.mgdInterop.download = async function (name, text, saveAs, jobId) {
    const bytes = window.mgdInterop._bytes(text);
    jobId = jobId || null;

    if (window.showSaveFilePicker) {
        try {
            if (window.mgdInterop._handleJob !== jobId) window.mgdInterop._handle = null;   // different job: pick again

            let handle = saveAs ? null : window.mgdInterop._handle;
            if (handle && !(await window.mgdInterop._canWrite(handle))) handle = null;

            if (!handle) {
                handle = await window.showSaveFilePicker({
                    id: window.mgdInterop._pid(jobId),
                    startIn: "downloads",
                    suggestedName: name,
                    types: window.mgdInterop._types
                });
                window.mgdInterop._handle = handle;
                window.mgdInterop._handleJob = jobId;
            }
            const writable = await handle.createWritable();
            await writable.write(bytes);
            await writable.close();
            return;
        } catch (e) {
            if (e.name === "AbortError") return;   // user cancelled the dialog
            // anything else: fall through to the normal download
        }
    }

    // fallback: plain download (browser may add " (1)")
    const blob = new Blob([bytes], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
};

window.mgdInterop.share = async function (name, text, jobId) {
    const file = new File([window.mgdInterop._bytes(text)], name, { type: "text/plain" });

    if (navigator.canShare?.({ files: [file] })) {
        try {
            await navigator.share({ files: [file], title: name });
            return;
        } catch (error) {
            if (error.name === "AbortError") return;          // user cancelled
            console.warn("Share failed, downloading instead:", error);
        }
    }
    await window.mgdInterop.download(name, text, false, jobId);
};

window.mgdInterop.canShare = () =>
    !!navigator.canShare && window.matchMedia("(pointer: coarse)").matches;   // touch-first devices
