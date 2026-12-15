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
    "KeyB": "b"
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

window.mgdInterop._handle = null;      // remembered for the session so Save overwrites the same file

window.mgdInterop.download = async function (name, text, saveAs) {
    if (window.showSaveFilePicker) {
        try {
            let handle = saveAs ? null : window.mgdInterop._handle;
            if (!handle) {
                handle = await window.showSaveFilePicker({
                    suggestedName: name,
                    types: [{ description: "MEMGEN data", accept: { "text/plain": [".mgd"] } }]
                });
                window.mgdInterop._handle = handle;
            }
            const writable = await handle.createWritable();
            await writable.write(text);
            await writable.close();
            return;
        } catch (e) {
            if (e.name === "AbortError") return;   // user cancelled the dialog
            // anything else: fall through to the normal download
        }
    }

    // fallback: plain download (browser may add " (1)")
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
};

window.mgdInterop.share = async function (name, text) {
    const file = new File([text], name, { type: "text/plain" });

    if (navigator.canShare?.({ files: [file] })) {
        try {
            await navigator.share({ files: [file], title: name });
            return;
        } catch (error) {
            if (error.name === "AbortError") return;          // user cancelled
            console.warn("Share failed, downloading instead:", error);
        }
    }
    await window.mgdInterop.download(name, text);
};

window.mgdInterop.canShare = () =>
    !!navigator.canShare && window.matchMedia("(pointer: coarse)").matches;   // touch-first devices
