import type{Metadata}from'next';
import SupportDesk from'../../components/support-desk';
import'../desk.css';
export const metadata:Metadata={title:'دعم حضوري',description:'لوحة فريق دعم حضوري',manifest:'/desk.webmanifest',robots:{index:false,follow:false},appleWebApp:{capable:true,statusBarStyle:'default',title:'دعم حضوري'}};
export default function Page(){return<SupportDesk/>}
