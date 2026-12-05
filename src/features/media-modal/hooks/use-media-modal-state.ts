import { useCallback, useRef, useState } from "react";
import type { MediaModalOpenState } from "../types";

interface MediaModalLaunch {
	key: number;
	state: MediaModalOpenState;
	close(): void;
}

export function useMediaModalState() {
	const [launch, setLaunch] = useState<MediaModalLaunch | null>(null);
	const nextKey = useRef(0);

	const open = useCallback((state: MediaModalOpenState): void => {
		const instance: MediaModalLaunch = {
			key: ++nextKey.current,
			state,
			close: () =>
				setLaunch((current) => (current === instance ? null : current)),
		};
		setLaunch(instance);
	}, []);

	return { launch, open };
}
