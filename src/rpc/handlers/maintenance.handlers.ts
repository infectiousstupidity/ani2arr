import { resetExtensionState as resetExtensionStateWorkflow } from "@/background/api-services";

export const maintenanceHandlers = {
	async resetExtensionState() {
		const permissionsCleared = await resetExtensionStateWorkflow();
		return { ok: true as const, permissionsCleared };
	},
};
