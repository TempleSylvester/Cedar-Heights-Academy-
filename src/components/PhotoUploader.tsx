import { useRef, useState } from 'react';
import { Upload, Loader2, AlertCircle } from 'lucide-react';
import { auth } from '../lib/firebase';
import { uploadProfilePhoto, validateImageFile } from '../lib/api';

interface PhotoUploaderProps {
  currentUrl?: string;
  onUploaded: (url: string) => void;
  disabled?: boolean;
  label?: string;
}

export function PhotoUploader({
  currentUrl,
  onUploaded,
  disabled = false,
  label = 'Change Photo (Max 2 MB)',
}: PhotoUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    const validationError = validateImageFile(file);
    if (validationError) {
      setError(validationError);
      e.target.value = '';
      return;
    }

    setUploading(true);
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('Please sign in again before uploading a photo.');
      }
      const url = await uploadProfilePhoto(file, idToken);
      onUploaded(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload photo.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        disabled={disabled || uploading}
        onChange={handleFileChange}
      />
      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-[#5E2FD6] text-white hover:bg-[#7C4DFF] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
          {uploading ? 'Uploading...' : currentUrl ? label : 'Upload Photo (Max 2 MB)'}
        </button>
        <span className="text-[11px] text-[#B6ADD4]">JPEG, PNG or WebP · max 2 MB</span>
      </div>
      {error && (
        <p className="inline-flex items-center gap-1.5 text-xs text-[#FDA4AF]">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
