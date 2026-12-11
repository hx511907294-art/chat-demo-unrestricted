import { translate, type TranslationKey } from '../../../i18n/index.js'

/** 导入导出失败的原因，key 对应界面提示文案。不用参数属性写法，node strip-only 模式可直接加载。 */
export class BackupError extends Error {
  readonly key: TranslationKey
  constructor(key: TranslationKey) {
    super(translate(key))
    this.key = key
    this.name = 'BackupError'
  }
}

export const fail = (key: TranslationKey): never => {
  throw new BackupError(key)
}
