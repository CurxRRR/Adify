'use client';

import { useEffect, useRef, useState } from 'react';
import { primitiveCases, type PrimitiveCase } from '@/lib/primitive-cases';
import {
  loadDocuments,
  parseDocument,
  type StudioDocument,
} from '@/lib/primitive-library';
import { LibraryDialog, StudioDialog } from './primitive-dialogs';
import './primitive-canvas-dialogs.css';

export function PrimitiveAssetLibrary({
  onOpen,
  onClose,
}: {
  onOpen: (doc: StudioDocument, copy: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [docs, setDocs] = useState<StudioDocument[]>([]);
  const [movie, setMovie] = useState<PrimitiveCase | null>(null);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    loadDocuments()
      .then((items) => {
        if (live) setDocs(items);
      })
      .catch((e) => {
        if (live) setError(String(e));
      });
    return () => {
      live = false;
    };
  }, []);
  async function choose(doc: StudioDocument, copy: boolean) {
    if (pending.current) return;
    pending.current = true;
    try {
      await onOpen(doc, copy);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      pending.current = false;
    }
  }
  const openCase = (item: (typeof primitiveCases)[number]) =>
    void choose(
      { project: item.project, caseId: item.id, references: item.references },
      true,
    );
  return (
    <>
      <input
        ref={picker}
        aria-label="导入素体工程文件"
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            await choose(parseDocument(JSON.parse(await file.text())), true);
          } catch (ex) {
            setError('工程导入失败：' + String(ex));
          }
        }}
      />
      {movie ? (
        <StudioDialog
          title={movie.name + ' · 案例影片'}
          wide
          onClose={() => setMovie(null)}
        >
          <div className="primitive-film">
            <video
              controls
              autoPlay
              playsInline
              src={movie.video}
              poster={movie.cover}
            >
              <track
                kind="captions"
                src={movie.captions}
                srcLang="zh"
                label="中文步骤"
              />
            </video>
            <footer>
              <button onClick={() => setMovie(null)}>返回案例</button>
              <a href={movie.video} download={movie.id + '.mp4'}>
                保存 MP4
              </a>
            </footer>
          </div>
        </StudioDialog>
      ) : (
        <LibraryDialog
          documents={docs}
          error={error}
          onDocument={(d) => void choose(d, false)}
          onCase={openCase}
          onVideo={setMovie}
          onClose={onClose}
          onImport={() => picker.current?.click()}
        />
      )}
    </>
  );
}
