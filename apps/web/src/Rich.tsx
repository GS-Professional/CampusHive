import Markdown from "react-markdown";
import gfm from "remark-gfm";
import math from "remark-math";
import katex from "rehype-katex";
import "katex/dist/katex.min.css";
export function Rich({ text }: { text: string }) {
  return (
    <div className="rich">
      <Markdown
        skipHtml
        remarkPlugins={[gfm, math]}
        rehypePlugins={[[katex, { trust: false, maxSize: 12, maxExpand: 500 }]]}
        components={{
          img: () => null,
          a: (props) => (
            <a href={props.href} rel="noreferrer" target="_blank">
              {props.children}
            </a>
          ),
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
