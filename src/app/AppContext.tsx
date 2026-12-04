/*
 * Copyright (c) 2026 Adrián Romero
 * SPDX-License-Identifier: MIT
 */

import {
    Accessor,
    batch,
    createContext,
    createEffect,
    createSignal,
    JSX,
    onCleanup,
    onMount,
    Setter,
    useContext,
} from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { translateAppError } from "@/shared/errors/AppError";
import Dialog from "@/shared/ui/dialog/Dialog";
import { formatPathForDisplay } from "@/shared/paths/PathPresentation";
import { SpinnerPanel } from "@/shared/ui/SpinnerPanel";
import { UserMessageError } from "@/shared/errors/UserMessageError";
import type { InitialConfig } from "@/backend/rusttypes";
import AboutDialog from "@/features/about/AboutDialog";
import OpenWorkspaceDialog from "@/features/workspace/OpenWorkspaceDialog";
import { TranslationKey, useI18N } from "@/i18n/Localization";
import { MessageInfoKind } from "@/shared/errors/messagesinfo";
import { loadShowHiddenFiles, saveShowHiddenFiles } from "@/preferences/HiddenFilesPreferences";
import { loadSidebarVisible, saveSidebarVisible } from "@/preferences/SidebarPreferences";
import { applyTheme, loadTheme, saveTheme, type AppTheme } from "@/preferences/ThemePreferences";
import {
    applyTypography,
    loadTypography,
    saveTypography,
    type AppTypography,
} from "@/preferences/TypographyPreferences";
import { loadFolderSort, saveFolderSort, type FolderSort } from "@/preferences/FolderSortPreferences";
import AppShortcuts, { type ShortcutDefinition } from "./AppShortcuts";

export type SaveFileHandler = (() => Promise<void>) & { flushEdits?: () => void };
export type ReloadFileHandler = () => Promise<void>;
export type PrintFileHandler = () => Promise<void>;
export type SearchFileHandler = () => void;
export type NavigateFileHandler = () => Promise<void>;
export type RenameEntryHandler = () => void | Promise<void>;
export type CreateEntryKind = "directory" | "markdown" | "text" | "diagram" | "chart" | "table" | "other";
export type CreateEntryHandler = (kind: CreateEntryKind) => void;
export type ToggleSourceModeHandler = () => Promise<void>;
export type ToggleSidebarHandler = () => void;
export type ToggleThemeHandler = () => void;
export type OnunloadHandler = () => Promise<void>;

export type AppContextValues = {
    main: {
        basepath: Accessor<string>;
        setBasepath: Setter<string>;
        openWorkspace: () => void;
        showAbout: () => void;
        filename: Accessor<string>;
        setFilename: Setter<string>;
        loadFilename: (filename: string, initialContent?: string) => Promise<void>;
        getNewFileContent: (basepath: string, filename: string) => string | undefined;
        loadFilenameAfterMutation: (filename: string) => Promise<void>;
        renameEntry: Accessor<RenameEntryHandler | null>;
        setRenameEntry: (handler: RenameEntryHandler | null) => void;
        createEntry: Accessor<CreateEntryHandler | null>;
        setCreateEntry: (handler: CreateEntryHandler | null) => void;
        navigateBack: Accessor<NavigateFileHandler | null>;
        setNavigateBack: (handler: NavigateFileHandler | null) => void;
        navigateForward: Accessor<NavigateFileHandler | null>;
        setNavigateForward: (handler: NavigateFileHandler | null) => void;
        onunload: Accessor<OnunloadHandler | null>;
        setOnunload: (handler: OnunloadHandler | null) => void;
        showAppMessage: (msg: string, info?: MessageInfoKind) => Promise<void>;
        showAppConfirmation: (
            msg: string,
            info?: MessageInfoKind,
            confirmKey?: TranslationKey
        ) => Promise<boolean>;
    };
    spinner: {
        showSpinner: () => void;
        hideSpinner: () => void;
        setSpinnerParams: (text: string) => void;
    };
    editor: {
        sourceMode: Accessor<boolean>;
        setSourceMode: Setter<boolean>;
        sourceModeAvailable: Accessor<boolean>;
        setSourceModeAvailable: Setter<boolean>;
        toggleSourceMode: Accessor<ToggleSourceModeHandler | null>;
        setToggleSourceMode: (handler: ToggleSourceModeHandler | null) => void;
        saveFile: Accessor<SaveFileHandler | null>;
        setSaveFile: (handler: SaveFileHandler | null) => void;
        reloadFile: Accessor<ReloadFileHandler | null>;
        setReloadFile: (handler: ReloadFileHandler | null) => void;
        printFile: Accessor<PrintFileHandler | null>;
        setPrintFile: (handler: PrintFileHandler | null) => void;
        searchFile: Accessor<SearchFileHandler | null>;
        setSearchFile: (handler: SearchFileHandler | null) => void;
        sidebarVisible: Accessor<boolean>;
        setSidebarVisible: Setter<boolean>;
        folderSort: Accessor<FolderSort>;
        setFolderSort: Setter<FolderSort>;
        showHiddenFiles: Accessor<boolean>;
        setShowHiddenFiles: Setter<boolean>;
        toggleSidebar: Accessor<ToggleSidebarHandler | null>;
        setToggleSidebar: (handler: ToggleSidebarHandler | null) => void;
        theme: Accessor<AppTheme>;
        setTheme: Setter<AppTheme>;
        toggleTheme: ToggleThemeHandler;
        typography: Accessor<AppTypography>;
        setTypography: Setter<AppTypography>;
        fileModified: Accessor<boolean>;
        setFileModified: Setter<boolean>;
    };
};

export const AppContext = createContext<AppContextValues>();

export function useAppContext() {
    const value = useContext(AppContext);
    if (!value) {
        throw new Error("Missing context Provider");
    }
    return value;
}

export function AppProvider(props: {
    initialBasepath: string;
    initialFilename: string;
    children: JSX.Element;
}): JSX.Element {
    const { t } = useI18N();
    const [basepath, setBasepath] = createSignal(props.initialBasepath);
    const [filename, setFilename] = createSignal(props.initialFilename);
    let newFileDraft: { basepath: string; filename: string; content: string } | undefined;
    const getNewFileContent = (draftBasepath: string, draftFilename: string): string | undefined =>
        newFileDraft?.basepath === draftBasepath && newFileDraft.filename === draftFilename
            ? newFileDraft.content
            : undefined;

    createEffect(() => {
        const title = `Plunibio - ${formatPathForDisplay(basepath())}`;
        document.title = title;
        void invoke("set_window_title", { title }).catch((error: unknown) => {
            console.error("Unable to update the window title:", error);
        });
    });

    const [sourceMode, setSourceMode] = createSignal(false);
    const [sourceModeAvailable, setSourceModeAvailable] = createSignal(false);
    const [toggleSourceMode, setToggleSourceModeSignal] = createSignal<ToggleSourceModeHandler | null>(null);
    const setToggleSourceMode = (handler: ToggleSourceModeHandler | null): void => {
        setToggleSourceModeSignal(() => handler);
    };
    const [saveFile, setSaveFileSignal] = createSignal<SaveFileHandler | null>(null);
    const [reloadFile, setReloadFileSignal] = createSignal<ReloadFileHandler | null>(null);
    const [printFile, setPrintFileSignal] = createSignal<PrintFileHandler | null>(null);
    const setPrintFile = (handler: PrintFileHandler | null): void => {
        setPrintFileSignal(() => handler);
    };
    const [searchFile, setSearchFileSignal] = createSignal<SearchFileHandler | null>(null);
    const [navigateBack, setNavigateBackSignal] = createSignal<NavigateFileHandler | null>(null);
    const [navigateForward, setNavigateForwardSignal] =
        createSignal<NavigateFileHandler | null>(null);
    const [renameEntry, setRenameEntrySignal] = createSignal<RenameEntryHandler | null>(null);
    const [createEntry, setCreateEntrySignal] = createSignal<CreateEntryHandler | null>(null);
    const [sidebarVisible, setSidebarVisibleSignal] = createSignal(loadSidebarVisible());
    const [folderSort, setFolderSortSignal] = createSignal<FolderSort>(loadFolderSort());
    const setFolderSort: Setter<FolderSort> = (value) => {
        const next = setFolderSortSignal(value);
        saveFolderSort(next);
        return next;
    };
    const [showHiddenFiles, setShowHiddenFilesSignal] = createSignal(loadShowHiddenFiles());
    const [toggleSidebar, setToggleSidebarSignal] = createSignal<ToggleSidebarHandler | null>(null);
    const initialTheme = loadTheme();
    applyTheme(initialTheme);
    const [theme, setThemeSignal] = createSignal<AppTheme>(initialTheme);
    const initialTypography = loadTypography();
    applyTypography(initialTypography);
    const [typography, setTypographySignal] = createSignal<AppTypography>(initialTypography);
    const [onunload, setOnunloadSignal] = createSignal<OnunloadHandler | null>(null);
    const [fileModified, setFileModified] = createSignal(false);
    const [spinnerVisible, setSpinnerVisible] = createSignal(false);
    const [spinnerText, setSpinnerText] = createSignal("");
    const [workspaceDialogOpen, setWorkspaceDialogOpen] = createSignal(false);
    const [aboutDialogOpen, setAboutDialogOpen] = createSignal(false);

    const [appConfirm, setAppConfirm] = createSignal<(() => void) | null>(null);
    const [appClose, setAppClose] = createSignal<(() => void) | null>(null);
    const [appMessage, setAppMessage] = createSignal<string | null>(null);
    const [appCancelKey, setAppCancelKey] = createSignal<TranslationKey>("dialog.cancel");
    const [appConfirmKey, setAppConfirmKey] = createSignal<TranslationKey>("dialog.continue");
    const [appMessageInfo, setAppMessageInfo] = createSignal<MessageInfoKind>("status");

    const showSpinner = () => setSpinnerVisible(true);
    const hideSpinner = () => setSpinnerVisible(false);
    const setSpinnerParams = (text: string) => setSpinnerText(text);
    const setSaveFile = (handler: SaveFileHandler | null) => {
        setSaveFileSignal(() => handler);
    };
    const setReloadFile = (handler: ReloadFileHandler | null) => {
        setReloadFileSignal(() => handler);
    };
    const setSearchFile = (handler: SearchFileHandler | null) => {
        setSearchFileSignal(() => handler);
    };
    const setNavigateBack = (handler: NavigateFileHandler | null) => {
        setNavigateBackSignal(() => handler);
    };
    const setNavigateForward = (handler: NavigateFileHandler | null) => {
        setNavigateForwardSignal(() => handler);
    };
    const setRenameEntry = (handler: RenameEntryHandler | null) => {
        setRenameEntrySignal(() => handler);
    };
    const setCreateEntry = (handler: CreateEntryHandler | null) => {
        setCreateEntrySignal(() => handler);
    };
    const setToggleSidebar = (handler: ToggleSidebarHandler | null) => {
        setToggleSidebarSignal(() => handler);
    };
    const setSidebarVisible: Setter<boolean> = (value) => {
        const previous = sidebarVisible();
        const visible = setSidebarVisibleSignal(value);
        if (visible !== previous) {
            saveSidebarVisible(visible);
        }
        return visible;
    };
    const setShowHiddenFiles: Setter<boolean> = (value) => {
        const previous = showHiddenFiles();
        const visible = setShowHiddenFilesSignal(value);
        if (visible !== previous) {
            saveShowHiddenFiles(visible);
        }
        return visible;
    };
    const setTheme: Setter<AppTheme> = (value) => {
        const previous = theme();
        const nextTheme = setThemeSignal(value);
        if (nextTheme !== previous) {
            applyTheme(nextTheme);
            saveTheme(nextTheme);
        }
        return nextTheme;
    };
    const toggleTheme = (): void => {
        setTheme((current) => (current === "light" ? "dark" : "light"));
    };
    const setTypography: Setter<AppTypography> = value => {
        const previous = typography();
        const nextTypography = setTypographySignal(value);
        if (nextTypography !== previous) {
            applyTypography(nextTypography);
            saveTypography(nextTypography);
        }
        return nextTypography;
    };
    const saveModifiedFile = (): void | Promise<void> => {
        const handler = saveFile();
        handler?.flushEdits?.();
        if (handler && fileModified()) {
            return handler();
        }
    };
    const shortcuts = [
        {
            id: "print",
            key: "p",
            phase: "capture",
            getHandler: printFile,
        },
        {
            id: "toggle-source-mode",
            key: "e",
            alt: true,
            phase: "capture",
            preventDefaultWhenUnavailable: false,
            getHandler: toggleSourceMode,
        },
        {
            id: "rename-entry",
            key: "F2",
            primary: false,
            phase: "capture",
            getHandler: renameEntry,
        },
        {
            id: "new-directory",
            key: "n",
            shift: true,
            preventDefaultWhenUnavailable: false,
            getHandler: () => {
                const handler = createEntry();
                return handler ? () => handler("directory") : null;
            },
        },
        {
            id: "new-markdown",
            key: "m",
            shift: true,
            preventDefaultWhenUnavailable: false,
            getHandler: () => {
                const handler = createEntry();
                return handler ? () => handler("markdown") : null;
            },
        },
        {
            id: "new-text",
            key: "t",
            shift: true,
            preventDefaultWhenUnavailable: false,
            getHandler: () => {
                const handler = createEntry();
                return handler ? () => handler("text") : null;
            },
        },
        {
            id: "open-workspace",
            key: "o",
            shift: true,
            phase: "capture",
            getHandler: () => openWorkspace,
        },
        {
            id: "save",
            key: "s",
            getHandler: () => saveModifiedFile,
        },
        {
            id: "reload",
            key: "r",
            getHandler: reloadFile,
        },
        {
            id: "search",
            key: "f",
            phase: "capture",
            getHandler: searchFile,
        },
        {
            id: "navigate-back",
            code: "Comma",
            alt: true,
            getHandler: navigateBack,
        },
        {
            id: "navigate-forward",
            code: "Period",
            alt: true,
            getHandler: navigateForward,
        },
        {
            id: "toggle-sidebar",
            key: "b",
            alt: true,
            getHandler: toggleSidebar,
        },
    ] satisfies readonly ShortcutDefinition[];

    const interactionsBlocked = (): boolean =>
        spinnerVisible() ||
        appMessage() !== null ||
        workspaceDialogOpen() ||
        aboutDialogOpen() ||
        document.querySelector("dialog[open]") !== null;

    const showAppMessage: (msg: string, info?: MessageInfoKind) => Promise<void> = (msg, info) => {
        return new Promise((resolve) => {
            setAppMessageInfo(info ?? "status");
            setAppCancelKey("dialog.close");
            setAppClose(() => resolve);
            setAppConfirm(() => null);
            setAppMessage(msg);
        });
    };

    const showAppConfirmation: (
        msg: string,
        info?: MessageInfoKind,
        confirmKey?: TranslationKey
    ) => Promise<boolean> = (msg, info, confirmKey) => {
        let confirmed = false;
        return new Promise((resolve) => {
            const onConfirm = (): void => {
                confirmed = true;
                setAppMessage(null);
            };
            const onClose = () => {
                resolve(confirmed);
            };
            setAppMessageInfo(info ?? "question");
            setAppCancelKey("dialog.cancel");
            setAppConfirmKey(confirmKey ?? "dialog.continue");
            setAppClose(() => onClose);
            setAppConfirm(() => onConfirm);
            setAppMessage(msg);
        });
    };

    const setOnunload = (handler: OnunloadHandler | null) => {
        setOnunloadSignal(() => handler);
    };

    const openWorkspace = (): void => {
        setWorkspaceDialogOpen(true);
    };

    const showAbout = (): void => {
        setAboutDialogOpen(true);
    };

    const selectWorkspace = async (nextBasepath: string): Promise<boolean> => {
        try {
            try {
                await onunload()?.();
            } catch (error: unknown) {
                setWorkspaceDialogOpen(false);
                const message =
                    error instanceof UserMessageError ? error.message : t("errors.unknown");
                const result = await showAppConfirmation(
                    t("dialog.navigationSaveFailed", { error: message }),
                    "error"
                );
                if (!result) {
                    setWorkspaceDialogOpen(true);
                    return false;
                }
            }

            const config = await invoke<InitialConfig>("set_current_basepath", {
                basepath: nextBasepath,
            });
            setOnunload(null);
            newFileDraft = undefined;
            batch(() => {
                setBasepath(config.basepath);
                setFilename(config.filename);
            });
            setWorkspaceDialogOpen(false);
            return true;
        } catch (error: unknown) {
            console.error("Unable to change the current workspace:", error);
            setWorkspaceDialogOpen(false);
            await showAppMessage(translateAppError(error, t), "error");
            setWorkspaceDialogOpen(true);
            return false;
        }
    };

    const commitFilename = async (nextFilename: string, initialContent?: string): Promise<void> => {
        newFileDraft = initialContent === undefined
            ? undefined
            : { basepath: basepath(), filename: nextFilename, content: initialContent };
        setFilename(nextFilename);
        try {
            await invoke("set_current_filename", { filename: nextFilename });
        } catch (error: unknown) {
            console.error("Unable to update the current filename:", error);
        }
    };

    const loadFilename = async (nextFilename: string, initialContent?: string): Promise<void> => {
        try {
            await onunload()?.();
            setOnunload(null);
        } catch (error: unknown) {
            const message = error instanceof UserMessageError ? error.message : t("errors.unknown");

            const result = await showAppConfirmation(
                t("dialog.navigationSaveFailed", { error: message }),
                "error"
            );
            if (!result) {
                return;
            }
            setOnunload(null);
        }
        await commitFilename(nextFilename, initialContent);
    };

    const loadFilenameAfterMutation = async (nextFilename: string): Promise<void> => {
        setOnunload(null);
        await commitFilename(nextFilename);
    };

    let unlistenCloseRequested: (() => void) | undefined;

    onMount(() => {
        let disposed = false;
        void getCurrentWindow()
            .onCloseRequested(async (event) => {
                event.preventDefault();

                try {
                    await onunload()?.();
                    setOnunload(null);
                } catch (error: unknown) {
                    const message =
                        error instanceof UserMessageError ? error.message : t("errors.unknown");
                    const result = await showAppConfirmation(
                        t("dialog.closeSaveFailed", { error: message }),
                        "error"
                    );
                    if (!result) {
                        return;
                    }
                    setOnunload(null);
                }
                await getCurrentWindow().destroy();
            })
            .then((unlisten) => {
                if (disposed) {
                    unlisten();
                } else {
                    unlistenCloseRequested = unlisten;
                }
            })
            .catch((error: unknown) => {
                console.error("Unable to register the application close handler:", error);
            });

        onCleanup(() => {
            disposed = true;
            unlistenCloseRequested?.();
        });
    });

    return (
        <AppContext.Provider
            value={{
                main: {
                    basepath,
                    setBasepath,
                    openWorkspace,
                    showAbout,
                    filename,
                    setFilename,
                    loadFilename,
                    getNewFileContent,
                    loadFilenameAfterMutation,
                    renameEntry,
                    setRenameEntry,
                    createEntry,
                    setCreateEntry,
                    navigateBack,
                    setNavigateBack,
                    navigateForward,
                    setNavigateForward,
                    onunload,
                    setOnunload,
                    showAppMessage,
                    showAppConfirmation,
                },
                spinner: {
                    showSpinner,
                    hideSpinner,
                    setSpinnerParams,
                },
                editor: {
                    sourceMode,
                    setSourceMode,
                    sourceModeAvailable,
                    setSourceModeAvailable,
                    toggleSourceMode,
                    setToggleSourceMode,
                    saveFile,
                    setSaveFile,
                    reloadFile,
                    setReloadFile,
                    printFile,
                    setPrintFile,
                    searchFile,
                    setSearchFile,
                    sidebarVisible,
                    setSidebarVisible,
                    folderSort,
                    setFolderSort,
                    showHiddenFiles,
                    setShowHiddenFiles,
                    toggleSidebar,
                    setToggleSidebar,
                    theme,
                    setTheme,
                    toggleTheme,
                    typography,
                    setTypography,
                    fileModified,
                    setFileModified,
                },
            }}
        >
            {props.children}
            <AppShortcuts
                shortcuts={shortcuts}
                interactionsBlocked={interactionsBlocked}
            />
            <SpinnerPanel visible={spinnerVisible()} text={spinnerText()} />

            <Dialog
                open={appMessage() !== null}
                info={appMessageInfo() ?? "status"}
                onCancel={() => setAppMessage(null)}
                message={appMessage() ?? ""}
                cancelLabel={t(appCancelKey())}
                confirmLabel={appConfirm() ? t(appConfirmKey()) : undefined}
                onConfirm={() => appConfirm()?.()}
                onClose={() => appClose()?.()}
            />
            <OpenWorkspaceDialog
                open={workspaceDialogOpen()}
                initialPath={basepath()}
                showHidden={showHiddenFiles()}
                onCancel={() => setWorkspaceDialogOpen(false)}
                onConfirm={selectWorkspace}
            />
            <AboutDialog open={aboutDialogOpen()} onClose={() => setAboutDialogOpen(false)} />
        </AppContext.Provider>
    );
}
