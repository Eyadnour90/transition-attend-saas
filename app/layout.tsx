import type {Metadata} from 'next';
import './globals.css';
import './readability.css';
import './owner.css';
import './company.css';
export const metadata:Metadata={title:'Hodoory | حضوري',description:'Attendance, payroll and people — built around your company.',manifest:'/manifest.webmanifest',icons:{apple:'/apple-touch-icon.png'},appleWebApp:{capable:true,statusBarStyle:'default',title:'حضوري'}};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="ar" dir="rtl"><body>{children}</body></html>}
