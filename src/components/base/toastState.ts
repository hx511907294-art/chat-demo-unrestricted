/**
 * 轻提示的组件侧入口：实现已下沉到 services/toast.ts（services 层不再反向依赖 components），
 * 这里只做 re-export，既有导入路径与导出名全部不变。
 */
export { showToast, useToast } from '../../services/toast.js'
