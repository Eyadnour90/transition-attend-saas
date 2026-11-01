import type {Metadata} from 'next';
import './globals.css';
export const metadata:Metadata={title:'Transition Attend',description:'Attendance, payroll and people — built around your company.',manifest:'/manifest.webmanifest',appleWebApp:{capable:true,statusBarStyle:'default',title:'Attend'}};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="ar" dir="rtl"><body>{children}</body></html>}
