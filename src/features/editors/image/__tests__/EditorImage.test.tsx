/*
 * Copyright (c) 2026 Adrián Romero
 * SPDX-License-Identifier: MIT
 */

import { render } from "solid-js/web";
import { expect, it, vi } from "vitest";
import { StoryAppProvider } from "@/app/__stories__/support/StoryAppProvider";
import I18NProvider from "@/i18n/Localization";
import EditorImage from "../EditorImage";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

it("retries loading the image from the error card", async () => {
    invoke.mockRejectedValueOnce(new Error("Read failed"));
    invoke.mockResolvedValueOnce({ content: [], isNew: false });
    const root = document.createElement("div");
    document.body.append(root);
    const dispose = render(() => (
        <I18NProvider>
            <StoryAppProvider basepath="/workspace" filename="test.png" reloadAvailable={false}>
                <EditorImage />
            </StoryAppProvider>
        </I18NProvider>
    ), root);

    try {
        const errorCard = () => root.querySelector('[data-testid="message-view"][data-message-kind="error"]');
        await vi.waitFor(() => expect(errorCard()?.querySelector("button")).toBeTruthy());
        errorCard()!.querySelector("button")!.click();

        await vi.waitFor(() => expect(errorCard()).toBeNull());
        const read = ["read_binary_file", { basepath: "/workspace", filename: "test.png" }];
        expect(invoke.mock.calls).toEqual([read, read]);
    } finally {
        dispose();
        root.remove();
    }
});
