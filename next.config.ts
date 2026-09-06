import type {NextConfig} from "next";
import {assertDeploymentBoundary} from "./src/config/deployment-boundary";

// Fail before building a deployable artifact from inherited production credentials.
assertDeploymentBoundary();
const nextConfig:NextConfig={reactStrictMode:true};
export default nextConfig;
