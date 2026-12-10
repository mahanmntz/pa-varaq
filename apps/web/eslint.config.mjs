import { baseConfig, prettierConfig, webConfigs } from "../../eslint.config.mjs";

export default [...baseConfig, ...webConfigs, prettierConfig];
