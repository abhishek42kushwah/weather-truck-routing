import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import toast from 'react-hot-toast'
import { afterEach } from 'vitest'

afterEach(() => {
  cleanup()
  toast.remove() // toasts live in a module-level store, so they would leak into the next test
})
