/**
 * Profile photo persistence — saves to app's document directory
 * with a unique filename each time to force Image re-render.
 */
import * as FileSystem from 'expo-file-system/legacy'
import * as SecureStore from 'expo-secure-store'

const PHOTO_KEY = 'olink_profile_photo_path'

/** Save a photo from a temp URI to a permanent unique-named file */
export async function saveProfilePhoto(tempUri: string): Promise<string> {
  // Delete old photo if exists
  try {
    const oldPath = await SecureStore.getItemAsync(PHOTO_KEY)
    if (oldPath) {
      const info = await FileSystem.getInfoAsync(oldPath)
      if (info.exists) await FileSystem.deleteAsync(oldPath, { idempotent: true })
    }
  } catch {}

  // Save with unique name (timestamp) so Image component sees a new URI
  const filename = `profile_${Date.now()}.jpg`
  const newPath = `${FileSystem.documentDirectory}${filename}`
  await FileSystem.copyAsync({ from: tempUri, to: newPath })
  await SecureStore.setItemAsync(PHOTO_KEY, newPath)
  return newPath
}

/** Load the saved profile photo URI, or null if none */
export async function loadProfilePhoto(): Promise<string | null> {
  try {
    const path = await SecureStore.getItemAsync(PHOTO_KEY)
    if (!path) return null
    const info = await FileSystem.getInfoAsync(path)
    return info.exists ? path : null
  } catch {
    return null
  }
}
