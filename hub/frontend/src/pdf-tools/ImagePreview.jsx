import { useEffect, useState } from 'react';

const A4 = 595 / 842; // width / height of an A4 portrait page
const H = 136;        // preview page height, css px

/**
 * "Ảnh sang PDF": the pages the chosen images will become, for the chosen page size (fitOption of Stirling
 * convert/img/pdf). Done with the images themselves in the browser, nothing is sent.
 *   fitDocumentToImage   page = image size
 *   maintainAspectRatio  A4 page, image fitted inside (margins), same proportions
 *   fillPage             A4 page, image stretched over the whole page
 */
export default function ImagePreview({ files, fit }) {
  const [urls, setUrls] = useState([]);
  const [ratio, setRatio] = useState({}); // url -> width / height

  useEffect(() => {
    const list = files.map((f) => URL.createObjectURL(f));
    setUrls(list);
    return () => list.forEach((u) => URL.revokeObjectURL(u));
  }, [files]);

  if (!urls.length) return null;
  return (
    <div className="ip">
      <div className="ip-head">Xem trước file PDF · {urls.length} trang</div>
      <ol className="ip-pages">
        {urls.map((u, i) => {
          const own = fit === 'fitDocumentToImage';
          const r = own ? ratio[u] || A4 : A4;
          return (
            <li key={u}>
              <div className={'ip-page ' + fit} style={{ width: Math.round(H * Math.min(r, 3)), height: H }}>
                <img src={u} alt="" onLoad={(e) => {
                  const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                  if (w && h) setRatio((p) => ({ ...p, [u]: w / h }));
                }} />
              </div>
              <span className="pp-n">{i + 1}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
