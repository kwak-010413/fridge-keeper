export function bindRecipeModeActions(document, { onAi, onLocal }) {
  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-recipe-mode]");
    if (!button || button.disabled) return;

    if (button.dataset.recipeMode === "ai") {
      onAi();
    } else if (button.dataset.recipeMode === "local") {
      onLocal();
    }
  });
}
