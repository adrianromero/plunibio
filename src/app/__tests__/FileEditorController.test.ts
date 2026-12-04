/*
 * Copyright (c) 2026 Adrián Romero
 * SPDX-License-Identifier: MIT
 */

import { DEFAULT_FOLDER_SORT, type FolderSort } from "@/preferences/FolderSortPreferences";
import { createRoot, createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
    AppContextValues,
    OnunloadHandler,
    ReloadFileHandler,
    SaveFileHandler,
} from "../AppContext";
import {
    createFileEditorController,
    type FileEditorAdapter,
    type FileEditorController,
    type FileEditorStorage,
} from "../FileEditorController";

let appContext: AppContextValues;
const localizationState = vi.hoisted(() => ({
    revision: null as (() => number) | null,
}));

vi.mock("../AppContext", () => ({
    useAppContext: () => appContext,
}));

vi.mock("@/i18n/Localization", () => ({
    hasTranslationKey: (key: string) => key === "backendErrors.read_failed",
    useI18N: () => ({
        t: (key: string) => {
            localizationState.revision?.();
            return key;
        },
    }),
}));

describe("createFileEditorController", () => {
    let dispose: (() => void) | undefined;
    let saveFile: SaveFileHandler | null;
    let reloadFile: ReloadFileHandler | null;
    let onunload: OnunloadHandler | null;
    let showAppMessage: AppContextValues["main"]["showAppMessage"];
    let showAppConfirmation: AppContextValues["main"]["showAppConfirmation"];
    let changeLocale: () => void;

    beforeEach(() => {
        const [localeRevision, setLocaleRevision] = createSignal(0);
        const [basepath, setBasepath] = createSignal("/documents");
        const [filename, setFilename] = createSignal("notes.md");
        const [fileModified, setFileModified] = createSignal(false);
        const [sidebarVisible, setSidebarVisible] = createSignal(true);
        const [folderSort, setFolderSort] = createSignal<FolderSort>({ ...DEFAULT_FOLDER_SORT });
        const [showHiddenFiles, setShowHiddenFiles] = createSignal(false);
        const [theme, setTheme] = createSignal<"light" | "dark">("light");
        const [typography, setTypography] = createSignal<
            "sans-serif" | "serif" | "modern" | "reading"
        >("sans-serif");
        saveFile = null;
        reloadFile = null;
        onunload = null;
        showAppMessage = vi.fn<AppContextValues["main"]["showAppMessage"]>(() =>
            Promise.resolve()
        );
        showAppConfirmation = vi.fn<AppContextValues["main"]["showAppConfirmation"]>(() =>
            Promise.resolve(true)
        );
        localizationState.revision = localeRevision;
        changeLocale = () => setLocaleRevision((revision) => revision + 1);

        appContext = {
            main: {
                basepath,
                setBasepath,
                openWorkspace: vi.fn(),
                showAbout: vi.fn(),
                filename,
                setFilename,
                loadFilename: vi.fn(() => Promise.resolve()),
                getNewFileContent: () => undefined,
                loadFilenameAfterMutation: vi.fn(() => Promise.resolve()),
                renameEntry: () => null,
                setRenameEntry: vi.fn(),
                createEntry: () => null,
                setCreateEntry: vi.fn(),
                navigateBack: () => null,
                setNavigateBack: vi.fn(),
                navigateForward: () => null,
                setNavigateForward: vi.fn(),
                onunload: () => onunload,
                setOnunload: (handler) => {
                    onunload = handler;
                },
                showAppMessage,
                showAppConfirmation,
            },
            spinner: {
                showSpinner: vi.fn(),
                hideSpinner: vi.fn(),
                setSpinnerParams: vi.fn(),
            },
            editor: {
                printFile: () => null,
                setPrintFile: vi.fn(),
                sourceMode: () => false,
                setSourceMode: vi.fn(),
                sourceModeAvailable: () => false,
                setSourceModeAvailable: vi.fn(),
                toggleSourceMode: () => null,
                setToggleSourceMode: vi.fn(),
                saveFile: () => saveFile,
                setSaveFile: (handler) => {
                    saveFile = handler;
                },
                reloadFile: () => reloadFile,
                setReloadFile: (handler) => {
                    reloadFile = handler;
                },
                searchFile: () => null,
                setSearchFile: vi.fn(),
                sidebarVisible,
                setSidebarVisible,
                folderSort,
                setFolderSort,
                showHiddenFiles,
                setShowHiddenFiles,
                toggleSidebar: () => null,
                setToggleSidebar: vi.fn(),
                theme,
                setTheme,
                toggleTheme: vi.fn(),
                typography,
                setTypography,
                fileModified,
                setFileModified,
            },
        };
    });

    afterEach(() => {
        dispose?.();
        dispose = undefined;
        localizationState.revision = null;
    });

    it.each([
        { isNew: true, expected: "# Workspace\n" },
        { isNew: false, expected: "" },
    ])("uses initial content only for a new file (isNew: $isNew)", async ({ isNew, expected }) => {
        const adapter: FileEditorAdapter = {
            getContent: vi.fn(() => Promise.resolve(expected)),
            replaceContent: vi.fn(() => Promise.resolve()),
            destroy: vi.fn(),
        };
        const storage: FileEditorStorage<string> = {
            read: vi.fn(() => Promise.resolve({ content: "", isNew })),
            write: vi.fn(() => Promise.resolve()),
        };
        const getNewFileContent = vi.fn(() => "# Workspace\n");

        createRoot((rootDispose) => {
            dispose = rootDispose;
            createFileEditorController("TestEditor", adapter, storage, getNewFileContent);
        });

        await vi.waitFor(() => expect(saveFile).not.toBeNull());
        expect(adapter.replaceContent).toHaveBeenCalledWith(expected, "notes.md", expect.any(Function));
        expect(getNewFileContent).toHaveBeenCalledTimes(isNew ? 1 : 0);
        expect(appContext.editor.fileModified()).toBe(isNew);
        expect(storage.write).not.toHaveBeenCalled();
    });

    it("focuses the editor after the initial load and a reload", async () => {
        const focus = vi.fn();
        const adapter: FileEditorAdapter = {
            getContent: vi.fn(() => Promise.resolve("content")),
            replaceContent: vi.fn(() => Promise.resolve()),
            focus,
            destroy: vi.fn(),
        };
        const storage: FileEditorStorage<string> = {
            read: vi.fn(() => Promise.resolve({ content: "loaded", isNew: false })),
            write: vi.fn(() => Promise.resolve()),
        };
        let controller!: FileEditorController;

        createRoot((rootDispose) => {
            dispose = rootDispose;
            controller = createFileEditorController("TestEditor", adapter, storage);
        });

        await vi.waitFor(() => {
            expect(controller.state().status).toBe("ready");
            expect(focus).toHaveBeenCalledTimes(1);
        });

        await reloadFile?.();

        await vi.waitFor(() => {
            expect(controller.state().status).toBe("ready");
            expect(focus).toHaveBeenCalledTimes(2);
        });
    });

    it("does not reload the file when the translation locale changes", async () => {
        const adapter: FileEditorAdapter = {
            getContent: vi.fn(() => Promise.resolve("edited content")),
            replaceContent: vi.fn(() => Promise.resolve()),
            destroy: vi.fn(),
        };
        const storage: FileEditorStorage<string> = {
            read: vi.fn(() => Promise.resolve({ content: "loaded", isNew: false })),
            write: vi.fn(() => Promise.resolve()),
        };
        let controller!: FileEditorController;

        createRoot((rootDispose) => {
            dispose = rootDispose;
            controller = createFileEditorController("TestEditor", adapter, storage);
        });

        await vi.waitFor(() => expect(controller.state().status).toBe("ready"));
        appContext.editor.setFileModified(true);

        changeLocale();
        await Promise.resolve();

        expect(storage.read).toHaveBeenCalledOnce();
        expect(adapter.replaceContent).toHaveBeenCalledOnce();
        expect(appContext.editor.fileModified()).toBe(true);
    });

    it("uses the same persistent error state when a reload fails", async () => {
        const adapter: FileEditorAdapter = {
            getContent: vi.fn(() => Promise.resolve("content")),
            replaceContent: vi.fn(() => Promise.resolve()),
            destroy: vi.fn(),
        };
        const storage: FileEditorStorage<string> = {
            read: vi
                .fn<FileEditorStorage<string>["read"]>()
                .mockResolvedValueOnce({ content: "loaded", isNew: false })
                .mockRejectedValueOnce({ code: "read_failed" }),
            write: vi.fn(() => Promise.resolve()),
        };
        let controller!: FileEditorController;

        createRoot((rootDispose) => {
            dispose = rootDispose;
            controller = createFileEditorController("TestEditor", adapter, storage);
        });

        await vi.waitFor(() => expect(controller.state().status).toBe("ready"));
        expect(saveFile).not.toBeNull();
        expect(reloadFile).not.toBeNull();

        await reloadFile?.();

        expect(controller.state()).toEqual({
            status: "error",
            message: "backendErrors.read_failed",
        });
        expect(saveFile).toBeNull();
        expect(onunload).toBeNull();
        expect(reloadFile).not.toBeNull();
        expect(showAppMessage).not.toHaveBeenCalled();
    });

    it("allows an initial-load error to recover through reload", async () => {
        let finishFailedEditorCleanup!: () => void;
        const failedEditorCleanup = new Promise<void>((resolve) => {
            finishFailedEditorCleanup = resolve;
        });
        const adapter: FileEditorAdapter = {
            getContent: vi.fn(() => Promise.resolve("content")),
            replaceContent: vi.fn(() => Promise.resolve()),
            destroy: vi
                .fn<FileEditorAdapter["destroy"]>()
                .mockReturnValueOnce(failedEditorCleanup)
                .mockResolvedValue(undefined),
        };
        const storage: FileEditorStorage<string> = {
            read: vi
                .fn<FileEditorStorage<string>["read"]>()
                .mockRejectedValueOnce(new Error("Invalid Markdown"))
                .mockResolvedValueOnce({ content: "recovered", isNew: false }),
            write: vi.fn(() => Promise.resolve()),
        };
        let controller!: FileEditorController;

        createRoot((rootDispose) => {
            dispose = rootDispose;
            controller = createFileEditorController("TestEditor", adapter, storage);
        });

        await vi.waitFor(() =>
            expect(controller.state()).toEqual({
                status: "error",
                message: "errors.loadFileFailed",
            })
        );
        expect(reloadFile).not.toBeNull();

        const retry = reloadFile?.();
        await vi.waitFor(() => expect(storage.read).toHaveBeenCalledTimes(2));
        expect(adapter.replaceContent).not.toHaveBeenCalled();

        finishFailedEditorCleanup();
        await retry;

        expect(controller.state().status).toBe("ready");
        expect(showAppConfirmation).not.toHaveBeenCalled();
        expect(adapter.replaceContent).toHaveBeenCalledWith(
            "recovered",
            "notes.md",
            expect.any(Function)
        );
        expect(saveFile).not.toBeNull();
        expect(onunload).not.toBeNull();
    });
});
