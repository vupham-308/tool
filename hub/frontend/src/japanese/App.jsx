import Choukai from './Choukai.jsx';

// One big tab "Tiếng Nhật"; inside it, one part per book. Only Nghe hiểu (Choukai Tasuku) for now.
export default function App() {
  return (
    <>
      <tb-topbar current="jp" home="../" auth-url="/user-service" />
      <main className="tb-page wrap">
        <header className="tb-head">
          <div className="tb-tile"><tb-art name="jp" /></div>
          <div>
            <h1>Tiếng Nhật</h1>
            <p>Nghe hiểu Minna no Nihongo II (Choukai Tasuku 25): nghe audio, script chạy theo từng câu, làm bài tập rồi chấm theo đáp án cuối sách.</p>
          </div>
        </header>
        <Choukai />
      </main>
    </>
  );
}
