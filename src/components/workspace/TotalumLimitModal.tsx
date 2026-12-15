"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRightIcon } from "lucide-react";
import { Modal } from "@/components/primitives";
import { Button } from "@/components/ui/button";
import {
    TOTALUM_LIMIT_EVENT,
    TOTALUM_UPGRADE_URL,
    totalumLimitCopy,
    type TotalumLimit,
} from "@/lib/totalum-limit";

export function TotalumLimitModal() {
    const [limit, setLimit] = React.useState<TotalumLimit | null>(null);

    React.useEffect(() => {
        const onLimit = (event: Event) => setLimit((event as CustomEvent<TotalumLimit>).detail);
        window.addEventListener(TOTALUM_LIMIT_EVENT, onLimit);
        return () => window.removeEventListener(TOTALUM_LIMIT_EVENT, onLimit);
    }, []);

    const copy = limit ? totalumLimitCopy(limit) : null;

    return (
        <Modal
            open={limit !== null}
            onOpenChange={(open) => !open && setLimit(null)}
            size="sm"
            title={copy?.title ?? ""}
            description={copy?.description}
            footer={
                <>
                    <Button variant="outline" onClick={() => setLimit(null)}>
                        Close
                    </Button>
                    <Button asChild className="gap-2" onClick={() => setLimit(null)}>
                        <Link href={TOTALUM_UPGRADE_URL} data-testid="totalum-limit-upgrade">
                            {limit?.kind === "projects" ? "Upgrade HYPER plan" : "Buy credits or upgrade plan"}
                            <ArrowRightIcon className="size-3.5 opacity-70" aria-hidden />
                        </Link>
                    </Button>
                </>
            }
        >
            {copy?.usage ? <p className="text-sm font-medium" data-testid="totalum-limit-usage">{copy.usage}</p> : null}
        </Modal>
    );
}
