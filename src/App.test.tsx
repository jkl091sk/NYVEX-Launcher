// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "./i18n";
import App from "./App";
import { useStore } from "./state";

beforeEach(() => {
  if (!HTMLDialogElement.prototype.showModal) {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
  }
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  useStore.setState({ search: "", dialog: null, notices: [], toast: null, libraryViews: {}, launching: {}, scanning: false, scanProvider: "" });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderApp() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("navigates to favorites and shows its empty state", () => {
  renderApp();
  fireEvent.click(screen.getByRole("link", { name: "Favorites" }));
  expect(
    screen.getByRole("heading", { name: "No favorites yet" }),
  ).toBeTruthy();
});

it("routes global search to the library in browser preview", () => {
  renderApp();
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "Test query" },
  });
  expect(screen.getByRole("heading", { name: "Library" })).toBeTruthy();
  expect(
    screen.getByRole("heading", { name: "No matching games" }),
  ).toBeTruthy();
});

it("disables native import in the browser", () => {
  renderApp();
  for (const button of screen.getAllByRole("button", { name: "Add Game" })) {
    expect((button as HTMLButtonElement).disabled).toBe(true);
  }
});

it("opens quick launch via Ctrl+K", () => {
  renderApp();
  fireEvent.keyDown(window, { key: "k", ctrlKey: true });
  expect(screen.getByRole("dialog", { name: "Quick launch" })).toBeTruthy();
  expect(screen.getByRole("combobox", { name: "Search games" })).toBeTruthy();
});

it("clears global search via Escape", () => {
  renderApp();
  const search = screen.getByRole("searchbox") as HTMLInputElement;
  fireEvent.change(search, { target: { value: "Cuphead" } });
  fireEvent.keyDown(search, { key: "Escape" });
  expect(search.value).toBe("");
});
