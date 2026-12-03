/*
 * Copyright (c) 2026 Adrián Romero
 * SPDX-License-Identifier: MIT
 */

import type { JSX } from "solid-js";
import styles from "./CardAction.module.css";

export type CardActionProps = {
    label: string;
    run: () => void | Promise<void>;
    disabled?: boolean;
    testId?: string;
};

export default function CardAction(props: CardActionProps): JSX.Element {
    return (
        <div class={styles.footer}>
            <button
                type="button"
                class="stdButton small"
                data-testid={props.testId}
                disabled={props.disabled}
                onClick={() => void props.run()}
            >
                {props.label}
            </button>
        </div>
    );
}
