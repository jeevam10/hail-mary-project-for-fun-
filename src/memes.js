// Gesture → meme mapping. Replace clips/subtitles with your Rocky assets.

export const MEMES = {
  dancing: { label: "dancing", clipFile: "../assets/rocky/dance.gif", subtitleText: "" },
  confused: { label: "confused", clipFile: "../assets/rocky/confuse.gif", subtitleText: "" },
  "thumbs down": { label: "thumbs down", clipFile: "../assets/rocky/thums up.gif", subtitleText: "" },
  amazed: { label: "amazed", clipFile: "../assets/rocky/amaze.gif", subtitleText: "" },
  bump: { label: "bump", clipFile: "../assets/rocky/fist bump.gif", subtitleText: "" },
};

export function listGestures(ulEl) {
  ulEl.textContent = "";
  for (const [id, meme] of Object.entries(MEMES)) {
    const li = document.createElement("li");
    li.textContent = `${meme.label}  →  ${id}`;
    ulEl.appendChild(li);
  }
}

