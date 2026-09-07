import {assertDeploymentBoundary} from "@/config/deployment-boundary";

/** Next awaits register before this server instance handles application requests. */
export function register(){assertDeploymentBoundary();}
