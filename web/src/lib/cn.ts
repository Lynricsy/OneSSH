import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/**
 * 登记 global.css 里的自定义字号与阴影档位：tailwind-merge 不认识的 text-2xs、shadow-pop
 * 会被当成颜色类，与 text-muted 之类互相吞掉。
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['2xs'] }],
      shadow: [{ shadow: ['pop', 'dialog'] }],
    },
  },
})

/** 合并 className：clsx 处理条件，tailwind-merge 消解冲突 utility */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))
