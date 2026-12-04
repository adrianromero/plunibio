/*
 * Copyright (c) 2026 Adrián Romero
 * SPDX-License-Identifier: MIT
 */

import { createResource, For, Show, type JSX } from "solid-js";
import { parse } from "yaml";
import { textFileStorage } from "@/app/FileEditorController";
import { splitMarkdownFrontmatter } from "@/features/editors/markdown/MarkdownFrontmatter";
import { useI18N } from "@/i18n/Localization";
import { formatPathForDisplay } from "@/shared/paths/PathPresentation";
import CardAction from "@/shared/ui/CardAction";
import { SpinnerIcon } from "@/shared/ui/SpinnerPanel";
import { workspaceReadmeContent } from "./NewFileTemplates";
import styles from "./EditorFolder.module.css";

export const README_FILENAME = "README.md";

async function readProperties(basepath: string) {
    try {
        const { content } = await textFileStorage.read(basepath, README_FILENAME);
        const { frontmatter } = splitMarkdownFrontmatter(content);
        const data: unknown = parse(frontmatter);
        if (!data || typeof data !== "object") return;
        const { title, description, tags } = data as Record<string, unknown>;
        return {
            title: typeof title === "string" ? title.trim() : "",
            description: typeof description === "string" ? description.trim() : "",
            tags: Array.isArray(tags) ? tags.filter((tag): tag is string =>
                typeof tag === "string" && tag.trim().length > 0
            ) : [],
        };
    } catch (error) {
        console.warn("Unable to read workspace properties:", error);
    }
}

export default function WorkspaceProperties(props: {
    basepath: string;
    hasReadme: boolean;
    onOpen: (initialContent: string) => void;
}): JSX.Element {
    const { t } = useI18N();
    const [properties] = createResource(() => props.hasReadme && props.basepath, readProperties);
    const directoryName = () => {
        const path = formatPathForDisplay(props.basepath);
        return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
    };
    const title = () => properties()?.title || directoryName();

    return (
        <section class={`contentView ${styles.properties}`}>
            <Show when={!properties.loading} fallback={
                <div class={styles.propertiesLoading} role="status" aria-label={t("folder.loading", { path: README_FILENAME })}>
                    <SpinnerIcon />
                </div>
            }>
                <h1 title={title()}>{title()}</h1>
                <p classList={{ [styles.placeholder]: !properties()?.description }}>
                    {properties()?.description || "description"}
                </p>
                <Show when={properties()?.tags.length}>
                    <ul class={styles.tags}>
                        <For each={properties()?.tags}>{(tag) => <li>{tag}</li>}</For>
                    </ul>
                </Show>
            </Show>
            <CardAction label={t("folder.openReadme")} run={() => props.onOpen(workspaceReadmeContent(directoryName()))} />
        </section>
    );
}
